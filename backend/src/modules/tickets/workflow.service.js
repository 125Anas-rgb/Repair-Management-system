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

const versionConflict = (current) =>
  new HttpError(409, 'VERSION_CONFLICT', 'Someone else changed this ticket. Reload to see the latest version.', {
    currentVersion: current,
  });

async function findVisible(ctx, id) {
  const ticket = await prisma.repairTicket.findFirst({ where: visibleWhere(ctx, { id }) });
  if (!ticket) throw notFound('Ticket not found.');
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
      await tx.assignment.create({ data: { shopId: ctx.shopId, ticketId: id, technicianId, assignedById: ctx.id } });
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
async function changeStatus(ctx, id, { to, message, version, testReport }, ip) {
  const ticket = await findVisible(ctx, id);
  const blocker = transitionBlocker(ctx, ticket, to);
  if (blocker) {
    const isPermission = /^Only the|^Assign a technician/.test(blocker);
    throw isPermission ? new HttpError(403, 'FORBIDDEN', blocker) : badRequest(blocker);
  }
  if (REASON_REQUIRED.includes(to) && !message) throw badRequest('Tell the customer why the device cannot be repaired.');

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
    await tx.statusHistory.create({
      data: { shopId: ctx.shopId, ticketId: id, fromStatus: ticket.status, toStatus: to, actorId: ctx.id, reason: message || null },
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

module.exports = { listTechnicians, assignTechnician, changeStatus, addNote, recordReturn, adminClose };
