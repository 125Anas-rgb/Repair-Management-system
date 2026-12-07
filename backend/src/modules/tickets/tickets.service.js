const crypto = require('node:crypto');
const QRCode = require('qrcode');
const prisma = require('../../db');
const env = require('../../config/env');
const { badRequest, notFound, HttpError } = require('../../utils/http');
const { audit } = require('../../utils/audit');
const { newTicketRef, sha256 } = require('../../utils/ids');
const { CLOSED_STATUSES, CANCELLABLE_STATUSES, TRACKING_LINK_DAYS } = require('../../config/constants');
const { allowedActions } = require('./workflow');
const approvals = require('./approvals.service');

/** Counter staff (admin, front desk) see all tickets; a technician-only user sees tickets assigned to them. */
const seesAllTickets = (ctx) => ctx.roles.includes('SHOP_ADMIN') || ctx.roles.includes('FRONT_DESK');

function visibleWhere(ctx, extra = {}) {
  const where = { shopId: ctx.shopId, ...extra }; // shopId always: shops never see each other's tickets (NFR-13)
  if (!seesAllTickets(ctx)) where.assignedTechnicianId = ctx.id;
  return where;
}

const person = { select: { id: true, fullName: true } };

const toListItem = (t) => ({
  id: t.id,
  publicRef: t.publicRef,
  status: t.status,
  priority: t.priority,
  deviceCategory: t.deviceCategory,
  brand: t.brand,
  model: t.model,
  customer: { id: t.customer.id, fullName: t.customer.fullName, phone: t.customer.phone },
  assignedTechnician: t.assignedTechnician,
  photoCount: t._count?.photos ?? 0,
  assignmentStatus: t.assignments?.[0]?.status ?? null,
  // The customer wrote in the approval conversation and nobody has replied yet.
  customerWaiting: t.approvals?.[0]?.messages?.[0]?.sender === 'CUSTOMER',
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});

/**
 * Tracking links (FR-18 to FR-21). The token in the link and QR code is HMAC-SHA256(secret, link id):
 * the database keeps only its SHA-256 hash, so a database leak reveals no working link,
 * but the server can rebuild the same token from the id to reprint the receipt.
 */
const trackingTokenFor = (linkId) => crypto.createHmac('sha256', env.trackingSecret).update(linkId).digest('base64url');

async function trackingPayload(token, expiresAt) {
  const url = `${env.webAppUrl}/track/${token}`;
  const qrDataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
  return { url, qrDataUrl, expiresAt };
}

/** New link for the ticket; older links stop working. */
async function issueTrackingLink(tx, ticket, actorId) {
  await tx.guestToken.updateMany({ where: { ticketId: ticket.id, revokedAt: null }, data: { revokedAt: new Date() } });
  const id = crypto.randomUUID();
  const token = trackingTokenFor(id);
  const expiresAt = new Date(Date.now() + TRACKING_LINK_DAYS * 24 * 60 * 60 * 1000);
  await tx.guestToken.create({
    data: { id, shopId: ticket.shopId, ticketId: ticket.id, tokenHash: sha256(token), expiresAt, createdById: actorId },
  });
  return trackingPayload(token, expiresAt);
}

/** The ticket's current link, rebuilt from its id, or null when there is none (or it was made with another secret). */
async function currentTrackingLink(ctx, id) {
  const ticket = await prisma.repairTicket.findFirst({ where: visibleWhere(ctx, { id }), select: { id: true } });
  if (!ticket) throw notFound('Ticket not found.');
  const link = await prisma.guestToken.findFirst({
    where: { ticketId: id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (!link) return { tracking: null };
  const token = trackingTokenFor(link.id);
  if (sha256(token) !== link.tokenHash) return { tracking: null };
  return { tracking: await trackingPayload(token, link.expiresAt) };
}

async function uniqueTicketRef(tx) {
  for (let i = 0; i < 5; i += 1) {
    const ref = newTicketRef();
    // eslint-disable-next-line no-await-in-loop
    if (!(await tx.repairTicket.findUnique({ where: { publicRef: ref } }))) return ref;
  }
  throw new Error('Could not generate a unique ticket reference.');
}

/**
 * Ticket intake (FR-08 to FR-10, FR-16). In one transaction:
 * find or create the customer by phone, create the ticket with a random reference,
 * record the first status (Received), create the tracking link, write the audit log.
 */
async function createTicket(ctx, input, ip) {
  return prisma.$transaction(async (tx) => {
    const phone = input.customer.phone;
    let customer = await tx.customer.findUnique({ where: { shopId_phone: { shopId: ctx.shopId, phone } } });
    if (customer) {
      // Front desk may correct the name or add an email while booking.
      const data = {};
      if (input.customer.fullName && input.customer.fullName !== customer.fullName) data.fullName = input.customer.fullName;
      if (input.customer.email && input.customer.email !== customer.email) data.email = input.customer.email;
      if (Object.keys(data).length) customer = await tx.customer.update({ where: { id: customer.id }, data });
    } else {
      customer = await tx.customer.create({
        data: { shopId: ctx.shopId, fullName: input.customer.fullName, phone, email: input.customer.email ?? null },
      });
    }

    const ticket = await tx.repairTicket.create({
      data: {
        shopId: ctx.shopId,
        publicRef: await uniqueTicketRef(tx),
        customerId: customer.id,
        deviceCategory: input.device.category,
        brand: input.device.brand,
        model: input.device.model,
        serialImei: input.device.serialImei ?? null,
        reportedIssue: input.reportedIssue,
        intakeCondition: input.intakeCondition ?? null,
        accessories: input.accessories ?? null,
        priority: input.priority,
        createdById: ctx.id,
      },
    });

    await tx.statusHistory.create({
      data: { shopId: ctx.shopId, ticketId: ticket.id, fromStatus: null, toStatus: 'RECEIVED', actorId: ctx.id, reason: 'Device received at the counter' },
    });
    const tracking = await issueTrackingLink(tx, ticket, ctx.id);
    await audit(
      {
        shopId: ctx.shopId,
        actorId: ctx.id,
        action: 'TICKET_CREATED',
        entity: 'repair_ticket',
        entityId: ticket.id,
        details: { publicRef: ticket.publicRef, customer: customer.fullName, device: `${ticket.brand} ${ticket.model}` },
        ip,
      },
      tx,
    );
    return { ticket: await loadTicket(tx, ctx, ticket.id), tracking };
  });
}

/**
 * List and search tickets (FR-13). `q` matches the reference, customer name or phone,
 * brand, model, or serial/IMEI. Newest first, paged.
 */
async function listTickets(ctx, { q, status, priority, technician, page = 1, pageSize = 20 }) {
  const where = visibleWhere(ctx);
  // technician: 'none' = not assigned yet, 'me' = mine, or a technician's user id
  if (technician === 'none') where.assignedTechnicianId = null;
  else if (technician === 'me') where.assignedTechnicianId = ctx.id;
  else if (technician && seesAllTickets(ctx)) where.assignedTechnicianId = technician;
  if (status === 'OPEN') where.status = { notIn: CLOSED_STATUSES };
  else if (status === 'CLOSED') where.status = { in: CLOSED_STATUSES };
  else if (status) where.status = status;
  if (priority) where.priority = priority;

  if (q) {
    const text = { contains: q, mode: 'insensitive' };
    const or = [{ publicRef: text }, { brand: text }, { model: text }, { serialImei: text }, { customer: { fullName: text } }];
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 3) or.push({ customer: { phone: { contains: digits.replace(/^0+/, '') } } });
    where.OR = or;
  }

  const [items, total] = await Promise.all([
    prisma.repairTicket.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        customer: true,
        assignedTechnician: person,
        _count: { select: { photos: true } },
        assignments: { where: { unassignedAt: null }, take: 1, select: { status: true } },
        approvals: {
          where: { status: 'PENDING' },
          take: 1,
          select: { messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { sender: true } } },
        },
      },
    }),
    prisma.repairTicket.count({ where }),
  ]);
  return { items: items.map(toListItem), total, page, pageSize };
}

/** Full ticket with customer, photos, status history and tracking link state. */
async function loadTicket(db, ctx, id) {
  const t = await db.repairTicket.findFirst({
    where: visibleWhere(ctx, { id }),
    include: {
      customer: true,
      createdBy: person,
      assignedTechnician: person,
      deviceReturnedBy: person,
      photos: { orderBy: { createdAt: 'asc' }, include: { uploadedBy: person } },
      statusHistory: { orderBy: { createdAt: 'asc' }, include: { actor: person } },
      notes: { orderBy: { createdAt: 'desc' }, include: { author: person } },
      assignments: { orderBy: { assignedAt: 'asc' }, include: { technician: person, assignedBy: person } },
      qualityChecks: { orderBy: { createdAt: 'desc' }, include: { testedBy: person } },
      approvals: {
        orderBy: { createdAt: 'desc' },
        include: { requestedBy: person, decider: person, messages: { orderBy: { createdAt: 'asc' }, include: { staff: person } } },
      },
      guestTokens: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, select: { expiresAt: true, createdAt: true } },
    },
  });
  if (!t) throw notFound('Ticket not found.');
  const current = t.assignments.find((a) => !a.unassignedAt) || null;
  const assignmentStatus = t.assignedTechnicianId ? (current?.status ?? 'ACCEPTED') : null;
  const lastAssignment = t.assignments.at(-1);
  return {
    ...toListItem({ ...t, _count: { photos: t.photos.length } }),
    serialImei: t.serialImei,
    reportedIssue: t.reportedIssue,
    intakeCondition: t.intakeCondition,
    accessories: t.accessories,
    cancelReason: t.cancelReason,
    version: t.version,
    customer: { id: t.customer.id, fullName: t.customer.fullName, phone: t.customer.phone, email: t.customer.email },
    createdBy: t.createdBy,
    deviceReturnedAt: t.deviceReturnedAt,
    deviceReturnedBy: t.deviceReturnedBy,
    isClosed: CLOSED_STATUSES.includes(t.status),
    canCancel: CANCELLABLE_STATUSES.includes(t.status),
    actions: allowedActions(ctx, { ...t, assignmentStatus }),
    assignmentStatus,
    // The last technician who declined, while nobody has taken the job yet.
    lastDecline:
      !t.assignedTechnicianId && lastAssignment?.status === 'DECLINED'
        ? { technician: lastAssignment.technician, reason: lastAssignment.declineReason, at: lastAssignment.respondedAt }
        : null,
    photos: t.photos.map((p) => ({
      id: p.id,
      originalName: p.originalName,
      mimeType: p.mimeType,
      sizeBytes: p.sizeBytes,
      uploadedBy: p.uploadedBy,
      createdAt: p.createdAt,
    })),
    statusHistory: t.statusHistory.map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      reason: h.reason,
      actor: h.actor,
      createdAt: h.createdAt,
    })),
    notes: t.notes.map((n) => ({
      id: n.id,
      kind: n.kind,
      body: n.body,
      timeSpentMinutes: n.timeSpentMinutes,
      partsRequired: n.partsRequired,
      author: n.author,
      createdAt: n.createdAt,
    })),
    // Latest approval request with its conversation; earlier ones are listed briefly.
    approval: approvals.staffView(t.approvals[0]),
    earlierApprovals: t.approvals.slice(1).map((a) => ({
      id: a.id,
      title: a.title,
      estimatedCost: a.estimatedCost,
      status: a.status,
      decidedBy: a.decidedBy,
      decidedAt: a.decidedAt,
      createdAt: a.createdAt,
    })),
    qualityChecks: t.qualityChecks.map((q) => ({
      id: q.id,
      result: q.result,
      report: q.report,
      nextStatus: q.nextStatus,
      testedBy: q.testedBy,
      createdAt: q.createdAt,
    })),
    assignments: t.assignments.map((a) => ({
      id: a.id,
      technician: a.technician,
      assignedBy: a.assignedBy,
      assignedAt: a.assignedAt,
      unassignedAt: a.unassignedAt,
      status: a.status,
      declineReason: a.declineReason,
      respondedAt: a.respondedAt,
    })),
    trackingLink: t.guestTokens[0] ? { active: true, expiresAt: t.guestTokens[0].expiresAt } : { active: false },
  };
}

const getTicket = (ctx, id) => loadTicket(prisma, ctx, id);

const versionConflict = (current) =>
  new HttpError(409, 'VERSION_CONFLICT', 'Someone else changed this ticket. Reload to see the latest version.', {
    currentVersion: current,
  });

/**
 * Edit intake details (FR-14). The client sends the `version` it loaded; if someone saved in
 * between, the update matches nothing and a 409 is returned instead of overwriting (FR-60).
 */
async function updateTicket(ctx, id, { version, ...changes }, ip) {
  const before = await prisma.repairTicket.findFirst({ where: { id, shopId: ctx.shopId } });
  if (!before) throw notFound('Ticket not found.');
  if (CLOSED_STATUSES.includes(before.status)) throw badRequest('A closed ticket cannot be edited.');
  if (before.status !== 'RECEIVED') {
    throw badRequest('Intake details are locked once the technician starts work. Add a note instead.');
  }

  const map = {
    deviceCategory: changes.device?.category,
    brand: changes.device?.brand,
    model: changes.device?.model,
    serialImei: changes.device?.serialImei,
    reportedIssue: changes.reportedIssue,
    intakeCondition: changes.intakeCondition,
    accessories: changes.accessories,
    priority: changes.priority,
  };
  const changed = {};
  for (const [key, value] of Object.entries(map)) {
    if (value !== undefined && value !== before[key]) changed[key] = { from: before[key], to: value };
  }
  if (!Object.keys(changed).length) {
    if (version !== before.version) throw versionConflict(before.version);
    return getTicket(ctx, id);
  }

  await prisma.$transaction(async (tx) => {
    const data = Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to]));
    const result = await tx.repairTicket.updateMany({
      where: { id, shopId: ctx.shopId, version },
      data: { ...data, version: { increment: 1 } },
    });
    if (result.count !== 1) throw versionConflict(before.version);
    await audit({ shopId: ctx.shopId, actorId: ctx.id, action: 'TICKET_UPDATED', entity: 'repair_ticket', entityId: id, details: changed, ip }, tx);
  });
  return getTicket(ctx, id);
}

/**
 * Cancel a ticket with a reason (FR-15, FR-87): only before repair starts.
 * The customer keeps seeing the ticket (as Cancelled) on their tracking page.
 */
async function cancelTicket(ctx, id, { reason, version }, ip) {
  const before = await prisma.repairTicket.findFirst({ where: { id, shopId: ctx.shopId } });
  if (!before) throw notFound('Ticket not found.');
  if (!CANCELLABLE_STATUSES.includes(before.status)) {
    throw badRequest('Only tickets that are Received, Diagnosing or Awaiting approval can be cancelled.');
  }

  await prisma.$transaction(async (tx) => {
    const result = await tx.repairTicket.updateMany({
      where: { id, shopId: ctx.shopId, version, status: { in: CANCELLABLE_STATUSES } },
      data: { status: 'CANCELLED', cancelReason: reason, version: { increment: 1 } },
    });
    if (result.count !== 1) throw versionConflict(before.version);
    // Cancelling while waiting for approval: the customer said no (by phone or at the counter).
    // Only the customer answers a request on the tracking page; cancelling withdraws it.
    await approvals.withdrawPending(tx, id);
    await tx.statusHistory.create({
      data: { shopId: ctx.shopId, ticketId: id, fromStatus: before.status, toStatus: 'CANCELLED', actorId: ctx.id, reason },
    });
    await audit(
      { shopId: ctx.shopId, actorId: ctx.id, action: 'TICKET_CANCELLED', entity: 'repair_ticket', entityId: id, details: { reason, from: before.status }, ip },
      tx,
    );
  });
  return getTicket(ctx, id);
}

/** New tracking link + QR (for a reprinted receipt). The previous QR stops working (FR-21). */
async function regenerateTrackingLink(ctx, id, ip) {
  const ticket = await prisma.repairTicket.findFirst({ where: { id, shopId: ctx.shopId } });
  if (!ticket) throw notFound('Ticket not found.');
  return prisma.$transaction(async (tx) => {
    const tracking = await issueTrackingLink(tx, ticket, ctx.id);
    await audit({ shopId: ctx.shopId, actorId: ctx.id, action: 'TRACKING_LINK_REGENERATED', entity: 'repair_ticket', entityId: id, ip }, tx);
    return tracking;
  });
}

/** Ticket counts per status for the dashboard. */
async function ticketStats(ctx) {
  const rows = await prisma.repairTicket.groupBy({ by: ['status'], where: visibleWhere(ctx), _count: { _all: true } });
  const byStatus = Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
  const total = rows.reduce((n, r) => n + r._count._all, 0);
  const closed = CLOSED_STATUSES.reduce((n, s) => n + (byStatus[s] || 0), 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const receivedToday = await prisma.repairTicket.count({ where: visibleWhere(ctx, { createdAt: { gte: today } }) });
  return { total, open: total - closed, closed, receivedToday, byStatus };
}

module.exports = {
  currentTrackingLink,
  createTicket,
  listTickets,
  getTicket,
  updateTicket,
  cancelTicket,
  regenerateTrackingLink,
  ticketStats,
  seesAllTickets,
  visibleWhere,
};
