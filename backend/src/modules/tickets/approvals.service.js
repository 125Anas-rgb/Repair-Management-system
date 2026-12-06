/**
 * Requests to the customer (FR-26, FR-29), answered only by the customer on the tracking page.
 *
 * APPROVAL: the technician moves the ticket to Awaiting approval and states exactly what needs
 *   approval (title, optional details and estimated cost). The customer can Approve (repair starts),
 *   Decline (ticket is cancelled, device ready to collect), send a Message, or call the shop.
 * PARTS: the technician moves the ticket to Awaiting parts and lists the parts the customer must
 *   provide. When the customer confirms "I have provided the parts", the ticket goes back to
 *   Diagnosing and the usual process continues.
 *
 * Staff cannot answer for the customer. If the ticket leaves the waiting status another way
 * (cancelled, unrepairable, admin close), the request is withdrawn.
 * Only one request per ticket is pending at a time. Messages belong to the request.
 */
const prisma = require('../../db');
const { badRequest, forbidden, notFound } = require('../../utils/http');
const { audit } = require('../../utils/audit');

const MAX_CUSTOMER_MESSAGES = 30; // per request, to stop a link being used for spam
const WAITING_STATUS = { APPROVAL: 'AWAITING_APPROVAL', PARTS: 'AWAITING_PARTS' };

/** The line shown in the status history and to the customer. */
function requestLine({ kind = 'APPROVAL', title, estimatedCost }) {
  if (kind === 'PARTS') return `Parts needed: ${title}. Please bring them to the shop.`;
  return estimatedCost != null ? `${title}: Rs ${estimatedCost.toLocaleString('en-PK')}` : title;
}

/** Called inside the status change to Awaiting approval / Awaiting parts. */
async function openRequest(tx, ctx, ticket, kind, { title, details, estimatedCost }) {
  await tx.approvalRequest.updateMany({
    where: { ticketId: ticket.id, status: 'PENDING' },
    data: { status: 'WITHDRAWN', decidedAt: new Date() },
  });
  return tx.approvalRequest.create({
    data: {
      shopId: ticket.shopId,
      ticketId: ticket.id,
      requestedById: ctx.id,
      kind,
      title,
      details: details || null,
      estimatedCost: kind === 'APPROVAL' ? (estimatedCost ?? null) : null,
    },
  });
}

/** Withdraw the pending request when the ticket leaves the waiting status another way. */
async function withdrawPending(tx, ticketId) {
  await tx.approvalRequest.updateMany({
    where: { ticketId, status: 'PENDING' },
    data: { status: 'WITHDRAWN', decidedAt: new Date() },
  });
}

/** Staff reply in the request's conversation: front desk or the assigned technician. */
async function staffMessage(ctx, ticketId, body, ip) {
  const ticket = await prisma.repairTicket.findFirst({ where: { id: ticketId, shopId: ctx.shopId } });
  if (!ticket) throw notFound('Ticket not found.');
  const isDesk = ctx.roles.includes('FRONT_DESK');
  const isTech = ctx.roles.includes('TECHNICIAN') && ticket.assignedTechnicianId === ctx.id;
  if (!isDesk && !isTech) throw forbidden('Only front desk and the assigned technician can reply to the customer.');
  const request = await prisma.approvalRequest.findFirst({ where: { ticketId, status: 'PENDING' } });
  if (!request) throw badRequest('There is no open request to the customer on this ticket.');

  await prisma.$transaction(async (tx) => {
    await tx.approvalMessage.create({ data: { shopId: ctx.shopId, requestId: request.id, sender: 'STAFF', staffId: ctx.id, body } });
    await audit({ shopId: ctx.shopId, actorId: ctx.id, action: 'APPROVAL_MESSAGE_SENT', entity: 'repair_ticket', entityId: ticketId, details: { requestId: request.id }, ip }, tx);
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Customer side (tracking page). `link` is the guest token row with its ticket, already checked.
// ---------------------------------------------------------------------------

/** The open request of this kind (or any kind), while the ticket is still waiting for it. */
async function pendingFor(link, kind) {
  const request = await prisma.approvalRequest.findFirst({ where: { ticketId: link.ticketId, status: 'PENDING' } });
  const ok = request && (!kind || request.kind === kind) && link.ticket.status === WAITING_STATUS[request.kind];
  if (!ok) throw badRequest('There is nothing waiting for your answer right now. Refresh the page.');
  return request;
}

/** The ticket must still be in the status the customer saw; otherwise someone changed it meanwhile. */
async function moveTicket(tx, link, from, to, extra = {}) {
  const res = await tx.repairTicket.updateMany({
    where: { id: link.ticketId, status: from },
    data: { status: to, ...extra, version: { increment: 1 } },
  });
  if (res.count !== 1) throw badRequest('This ticket has just changed. Refresh the page.');
}

async function answer(tx, link, request, status, note = null) {
  await tx.approvalRequest.update({
    where: { id: request.id },
    data: { status, decidedBy: 'CUSTOMER', decisionNote: note, decidedAt: new Date() },
  });
}

async function history(tx, link, from, to, reason) {
  await tx.statusHistory.create({
    data: { shopId: link.shopId, ticketId: link.ticketId, fromStatus: from, toStatus: to, actorId: null, reason },
  });
}

async function customerApprove(link, ip) {
  const request = await pendingFor(link, 'APPROVAL');
  await prisma.$transaction(async (tx) => {
    await moveTicket(tx, link, 'AWAITING_APPROVAL', 'REPAIRING');
    await answer(tx, link, request, 'APPROVED');
    await history(tx, link, 'AWAITING_APPROVAL', 'REPAIRING', `You approved: ${requestLine(request)}`);
    await audit({ shopId: link.shopId, action: 'APPROVAL_APPROVED_BY_CUSTOMER', entity: 'repair_ticket', entityId: link.ticketId, details: { requestId: request.id }, ip }, tx);
  });
}

async function customerDecline(link, reason, ip) {
  const request = await pendingFor(link, 'APPROVAL');
  const note = reason || null;
  await prisma.$transaction(async (tx) => {
    const cancelReason = note ? `Declined by the customer: ${note}` : 'Declined by the customer';
    await moveTicket(tx, link, 'AWAITING_APPROVAL', 'CANCELLED', { cancelReason });
    await answer(tx, link, request, 'DECLINED', note);
    await history(tx, link, 'AWAITING_APPROVAL', 'CANCELLED', 'You declined the repair. Your device is ready to collect.');
    await audit({ shopId: link.shopId, action: 'APPROVAL_DECLINED_BY_CUSTOMER', entity: 'repair_ticket', entityId: link.ticketId, details: { requestId: request.id, reason: note }, ip }, tx);
  });
}

/** The customer confirms they provided the parts: back to Diagnosing, then the usual process. */
async function customerProvidedParts(link, ip) {
  const request = await pendingFor(link, 'PARTS');
  await prisma.$transaction(async (tx) => {
    await moveTicket(tx, link, 'AWAITING_PARTS', 'DIAGNOSING');
    await answer(tx, link, request, 'PROVIDED');
    await history(tx, link, 'AWAITING_PARTS', 'DIAGNOSING', `You provided the parts: ${request.title}. The technician is checking the device again.`);
    await audit({ shopId: link.shopId, action: 'PARTS_PROVIDED_BY_CUSTOMER', entity: 'repair_ticket', entityId: link.ticketId, details: { requestId: request.id }, ip }, tx);
  });
}

async function customerMessage(link, body, ip) {
  const request = await pendingFor(link);
  const sent = await prisma.approvalMessage.count({ where: { requestId: request.id, sender: 'CUSTOMER' } });
  if (sent >= MAX_CUSTOMER_MESSAGES) throw badRequest('Too many messages. Please call the shop.');
  await prisma.$transaction(async (tx) => {
    await tx.approvalMessage.create({ data: { shopId: link.shopId, requestId: request.id, sender: 'CUSTOMER', body } });
    await audit({ shopId: link.shopId, action: 'APPROVAL_MESSAGE_FROM_CUSTOMER', entity: 'repair_ticket', entityId: link.ticketId, details: { requestId: request.id }, ip }, tx);
  });
}

/** The latest request with its conversation, as staff see it. */
const staffView = (r) =>
  r && {
    id: r.id,
    kind: r.kind,
    title: r.title,
    details: r.details,
    estimatedCost: r.estimatedCost,
    status: r.status,
    decidedBy: r.decidedBy,
    decider: r.decider,
    decisionNote: r.decisionNote,
    decidedAt: r.decidedAt,
    requestedBy: r.requestedBy,
    createdAt: r.createdAt,
    messages: r.messages.map((m) => ({ id: m.id, sender: m.sender, staff: m.staff, body: m.body, createdAt: m.createdAt })),
  };

/** The latest request as the customer sees it: no staff names. */
const customerView = (r) =>
  r && {
    kind: r.kind,
    title: r.title,
    details: r.details,
    estimatedCost: r.estimatedCost,
    status: r.status,
    decidedBy: r.decidedBy,
    decidedAt: r.decidedAt,
    createdAt: r.createdAt,
    messages: r.messages.map((m) => ({ from: m.sender === 'CUSTOMER' ? 'YOU' : 'SHOP', body: m.body, at: m.createdAt })),
  };

module.exports = {
  requestLine,
  openRequest,
  withdrawPending,
  staffMessage,
  customerApprove,
  customerDecline,
  customerProvidedParts,
  customerMessage,
  staffView,
  customerView,
};
