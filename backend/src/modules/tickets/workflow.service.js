/**
 * Repair work on a ticket after intake: technician assignment (FR-30), status changes
 * (FR-25 to FR-28, FR-88), technician notes (FR-31 to FR-33) and device return (FR-89).
 * Every change checks the ticket `version` the user saw, so two people cannot overwrite
 * each other (FR-60), and is written to the audit log.
 */
const prisma = require('../../db');
const { badRequest, forbidden, notFound, HttpError } = require('../../utils/http');
const { audit } = require('../../utils/audit');
const { CLOSED_STATUSES } = require('../../config/constants');
const {
  REASON_REQUIRED,
  RETURNABLE_STATUSES,
  TEST_REPORT_FROM,
  transitionBlocker,
  isFrontDesk,
  isAdmin,
  isAssignedTech,
} = require('./workflow');
const { visibleWhere, getTicket } = require('./tickets.service');
const approvals = require('./approvals.service');

const versionConflict = (current) =>
  new HttpError(409, 'VERSION_CONFLICT', 'Someone else changed this ticket. Reload to see the latest version.', {
    currentVersion: current,
  });

/** The ticket, plus `assignmentStatus`: the current technician's answer (PENDING / ACCEPTED, or null). */
async function findVisible(ctx, id) {
  const ticket = await prisma.repairTicket.findFirst({
    where: visibleWhere(ctx, { id }),
    include: { assignments: { where: { unassignedAt: null }, take: 1, select: { id: true, status: true } } },
  });
  if (!ticket) throw notFound('Ticket not found.');
  ticket.currentAssignment = ticket.assignments[0] || null;
  ticket.assignmentStatus = ticket.currentAssignment?.status ?? null;
  return ticket;
}

/** Bump the version only if it is still the one the user saw; otherwise 409. */
async function bumpVersion(tx, ticket, version, data = {}) {
  const result = await tx.repairTicket.updateMany({
    where: { id: ticket.id, shopId: ticket.shopId, version, status: ticket.status },
    data: { ...data, version: { increment: 1 } },
  });
  if (result.count !== 1) throw versionConflict(ticket.version);
}

/** Active staff of this shop who can repair devices, with how many open tickets each has. */
async function listTechnicians(ctx) {
  const members = await prisma.shopMember.findMany({
    where: { shopId: ctx.shopId, isActive: true, isTechnician: true, user: { isActive: true } },
    include: { user: { select: { id: true, fullName: true, phone: true } } },
    orderBy: { user: { fullName: 'asc' } },
  });
  const load = await prisma.repairTicket.groupBy({
    by: ['assignedTechnicianId'],
    where: { shopId: ctx.shopId, assignedTechnicianId: { in: members.map((m) => m.userId) }, status: { notIn: CLOSED_STATUSES } },
    _count: { _all: true },
  });
  const openBy = Object.fromEntries(load.map((r) => [r.assignedTechnicianId, r._count._all]));
  return {
    items: members.map((m) => ({ id: m.user.id, fullName: m.user.fullName, phone: m.user.phone, openTickets: openBy[m.userId] || 0 })),
  };
}

/**
 * Assign, reassign or (before work starts) unassign the technician (FR-30).
 * The old assignment row is closed and a new one opened, so the full history is kept.
 */
async function assignTechnician(ctx, id, { technicianId, version }, ip) {
  if (!isFrontDesk(ctx)) throw forbidden('Only the front desk can assign technicians.');
  const ticket = await findVisible(ctx, id);
  if (CLOSED_STATUSES.includes(ticket.status)) throw badRequest('A closed ticket cannot be reassigned.');
  if (technicianId === ticket.assignedTechnicianId) {
    if (version !== ticket.version) throw versionConflict(ticket.version);
    return getTicket(ctx, id);
  }

  let technician = null;
  if (technicianId) {
    const member = await prisma.shopMember.findFirst({
      where: { shopId: ctx.shopId, userId: technicianId, isActive: true, isTechnician: true, user: { isActive: true } },
      include: { user: { select: { id: true, fullName: true } } },
    });
    if (!member) throw badRequest('Choose an active technician from your shop.');
    technician = member.user;
  } else if (ticket.status !== 'RECEIVED') {
    throw badRequest('Work has started on this ticket. Choose another technician instead of removing the technician.');
  }

  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, ticket, version, { assignedTechnicianId: technicianId || null });
    await tx.assignment.updateMany({ where: { ticketId: id, unassignedAt: null }, data: { unassignedAt: new Date() } });
    if (technicianId) {
      // The technician accepts or declines the job. If nobody else in the shop could take it,
      // there is no choice: it is accepted at once.
      const others = await tx.shopMember.count({
        where: { shopId: ctx.shopId, isActive: true, isTechnician: true, userId: { not: technicianId }, user: { isActive: true } },
      });
      await tx.assignment.create({
        data: {
          shopId: ctx.shopId,
          ticketId: id,
          technicianId,
          assignedById: ctx.id,
          status: others > 0 ? 'PENDING' : 'ACCEPTED',
          respondedAt: others > 0 ? null : new Date(),
        },
      });
    }
    await audit(
      {
        shopId: ctx.shopId,
        actorId: ctx.id,
        action: technicianId ? 'TICKET_ASSIGNED' : 'TICKET_UNASSIGNED',
        entity: 'repair_ticket',
        entityId: id,
        details: { from: ticket.assignedTechnicianId, to: technicianId || null, technician: technician?.fullName ?? null },
        ip,
      },
      tx,
    );
  });
  return getTicket(ctx, id);
}

/**
 * Move a ticket to its next status (FR-26 to FR-28). The message is optional except for
 * Unrepairable (FR-88); it is shown to the customer on the tracking page (FR-29).
 * Ready for pickup → Completed means the device was handed over, so it also records the return (FR-89).
 */
async function changeStatus(ctx, id, { to, message, version, testReport, approval, parts }, ip) {
  const ticket = await findVisible(ctx, id);
  const blocker = transitionBlocker(ctx, ticket, to);
  if (blocker) {
    const isPermission = /^Only the|^Assign a technician/.test(blocker);
    throw isPermission ? new HttpError(403, 'FORBIDDEN', blocker) : badRequest(blocker);
  }
  if (REASON_REQUIRED.includes(to) && !message) throw badRequest('Tell the customer why the device cannot be repaired.');

  // Asking for approval: the technician must say exactly what the customer is asked to approve.
  if (to === 'AWAITING_APPROVAL' && !approval?.title) {
    throw badRequest('Say what the customer needs to approve, e.g. "Replace battery".');
  }
  if (to === 'AWAITING_PARTS' && !parts?.list) {
    throw badRequest('Write which parts the customer must provide, e.g. "Battery for Galaxy S21".');
  }

  // Leaving Quality check: the technician writes what was tested and found (FR-48).
  let report = null;
  if (TEST_REPORT_FROM.includes(ticket.status)) {
    if (!testReport || testReport.length < 5) throw badRequest('Write the test report: what you tested and what you found.');
    report = { result: to === 'READY_FOR_PICKUP' ? 'PASSED' : 'FAILED', text: testReport };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const data = to === 'COMPLETED' ? { status: to, deviceReturnedAt: now, deviceReturnedById: ctx.id } : { status: to };
    await bumpVersion(tx, ticket, version, data);
    let reason = message || null;
    if (to === 'AWAITING_APPROVAL') {
      await approvals.openRequest(tx, ctx, ticket, 'APPROVAL', approval);
      reason = message || `Your approval is needed: ${approvals.requestLine({ kind: 'APPROVAL', ...approval })}`;
    } else if (to === 'AWAITING_PARTS') {
      const request = { title: parts.list, details: parts.details };
      await approvals.openRequest(tx, ctx, ticket, 'PARTS', request);
      reason = message || approvals.requestLine({ kind: 'PARTS', ...request });
    } else if (ticket.status === 'AWAITING_APPROVAL' || ticket.status === 'AWAITING_PARTS') {
      // Left the waiting status another way (e.g. Unrepairable): the request no longer applies.
      await approvals.withdrawPending(tx, id);
    }
    await tx.statusHistory.create({
      data: { shopId: ctx.shopId, ticketId: id, fromStatus: ticket.status, toStatus: to, actorId: ctx.id, reason },
    });
    if (report) {
      await tx.qualityCheck.create({
        data: {
          shopId: ctx.shopId,
          ticketId: id,
          testedById: ctx.id,
          result: report.result,
          report: report.text,
          items: [],
          nextStatus: to,
        },
      });
    }
    await audit(
      {
        shopId: ctx.shopId,
        actorId: ctx.id,
        action: 'TICKET_STATUS_CHANGED',
        entity: 'repair_ticket',
        entityId: id,
        details: { from: ticket.status, to, message: message || null, testResult: report?.result ?? null },
        ip,
      },
      tx,
    );
  });
  return getTicket(ctx, id);
}

/**
 * Technician notes (FR-31 to FR-33). Diagnosis and repair notes are written by the assigned
 * technician; front desk and the assigned technician can add internal notes.
 * Notes are staff-only: never sent to the tracking page (FR-24, FR-32).
 */
async function addNote(ctx, id, { kind, body, timeSpentMinutes, partsRequired }, ip) {
  const ticket = await findVisible(ctx, id);
  const worker = isAssignedTech(ctx, ticket);
  if (kind !== 'INTERNAL' && !worker) {
    throw forbidden('Only the assigned technician can write diagnosis and repair notes.');
  }
  if (!worker && !isFrontDesk(ctx)) throw forbidden('Only front desk and the assigned technician can add notes.');
  const note = await prisma.$transaction(async (tx) => {
    const created = await tx.ticketNote.create({
      data: {
        shopId: ctx.shopId,
        ticketId: id,
        authorId: ctx.id,
        kind,
        body,
        timeSpentMinutes: kind === 'INTERNAL' ? null : timeSpentMinutes ?? null,
        partsRequired: kind === 'INTERNAL' ? null : partsRequired ?? null,
        isInternal: true,
      },
    });
    await audit({ shopId: ctx.shopId, actorId: ctx.id, action: 'TICKET_NOTE_ADDED', entity: 'repair_ticket', entityId: id, details: { kind }, ip }, tx);
    return created;
  });
  return { id: note.id };
}

/** Record that a cancelled or unrepairable device was handed back to the customer (FR-89). */
async function recordReturn(ctx, id, { version }, ip) {
  if (!isFrontDesk(ctx)) throw forbidden('Only the front desk can record a device return.');
  const ticket = await findVisible(ctx, id);
  if (!RETURNABLE_STATUSES.includes(ticket.status)) {
    throw badRequest('Record a return only for cancelled or unrepairable tickets. For a finished repair, use "Hand over to customer".');
  }
  if (ticket.deviceReturnedAt) throw badRequest('This device has already been returned.');

  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, ticket, version, { deviceReturnedAt: new Date(), deviceReturnedById: ctx.id });
    await audit({ shopId: ctx.shopId, actorId: ctx.id, action: 'DEVICE_RETURNED', entity: 'repair_ticket', entityId: id, details: { status: ticket.status }, ip }, tx);
  });
  return getTicket(ctx, id);
}

/**
 * The shop admin closes a ticket that has a problem (a dispute, a ticket stuck too long, a mistake).
 * Works from any open status, needs a reason, and ends the ticket as Cancelled. The reason is shown
 * to the customer; front desk then records the device return as for any cancelled ticket.
 */
async function adminClose(ctx, id, { reason, version }, ip) {
  if (!isAdmin(ctx)) throw forbidden('Only the shop admin can close a ticket this way.');
  const ticket = await prisma.repairTicket.findFirst({ where: { id, shopId: ctx.shopId } });
  if (!ticket) throw notFound('Ticket not found.');
  if (CLOSED_STATUSES.includes(ticket.status)) throw badRequest('This ticket is already closed.');

  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, ticket, version, { status: 'CANCELLED', cancelReason: reason });
    await approvals.withdrawPending(tx, id);
    await tx.statusHistory.create({
      data: { shopId: ctx.shopId, ticketId: id, fromStatus: ticket.status, toStatus: 'CANCELLED', actorId: ctx.id, reason },
    });
    await audit(
      { shopId: ctx.shopId, actorId: ctx.id, action: 'TICKET_CLOSED_BY_ADMIN', entity: 'repair_ticket', entityId: id, details: { from: ticket.status, reason }, ip },
      tx,
    );
  });
  return getTicket(ctx, id);
}

/**
 * The assigned technician accepts or declines the job. Declining needs a reason and removes them
 * from the ticket; front desk then assigns someone else. No answer is asked of a shop's only technician.
 */
async function respondToAssignment(ctx, id, { accept, reason, version }, ip) {
  const ticket = await findVisible(ctx, id);
  if (!ctx.roles.includes('TECHNICIAN') || ticket.assignedTechnicianId !== ctx.id) {
    throw forbidden('Only the assigned technician can accept or decline this job.');
  }
  if (ticket.assignmentStatus !== 'PENDING') throw badRequest('You have already answered this job.');
  if (!accept && !reason) throw badRequest('Tell the front desk why you cannot take this job.');

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    if (accept) {
      await bumpVersion(tx, ticket, version);
      await tx.assignment.update({ where: { id: ticket.currentAssignment.id }, data: { status: 'ACCEPTED', respondedAt: now } });
    } else {
      await bumpVersion(tx, ticket, version, { assignedTechnicianId: null });
      await tx.assignment.update({
        where: { id: ticket.currentAssignment.id },
        data: { status: 'DECLINED', respondedAt: now, unassignedAt: now, declineReason: reason },
      });
    }
    await audit(
      { shopId: ctx.shopId, actorId: ctx.id, action: accept ? 'JOB_ACCEPTED' : 'JOB_DECLINED', entity: 'repair_ticket', entityId: id, details: { reason: reason || null }, ip },
      tx,
    );
  });
  // After declining, the technician can no longer see the ticket.
  return accept ? getTicket(ctx, id) : { declined: true };
}

module.exports = { listTechnicians, assignTechnician, changeStatus, addNote, recordReturn, adminClose, respondToAssignment };
