/**
 * Guest tracking (FR-18 to FR-24, FR-29): what a customer sees after scanning the QR code.
 * No account: the token in the link is the only key. It is looked up by its SHA-256 hash.
 *
 * Shown: the shop's public contact details, the device (type, brand, model), the problem the
 * customer reported, the status and the customer-visible timeline.
 * Never shown (FR-24): internal notes, staff names, serial/IMEI, the customer's phone or email,
 * other tickets, intake photos, audit data.
 */
const prisma = require('../../db');
const { HttpError } = require('../../utils/http');
const { sha256 } = require('../../utils/ids');
const { CLOSED_STATUSES } = require('../../config/constants');
const approvals = require('../tickets/approvals.service');

// One answer for wrong, expired and revoked links, so a guesser learns nothing.
const invalidLink = () =>
  new HttpError(404, 'TRACKING_LINK_INVALID', 'This tracking link is not valid or has expired. Ask the shop for a new one.');

/** The active link for this token, with its ticket, or a 404 that looks the same for every bad link. */
async function findLink(token, include = {}) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw invalidLink();
  const link = await prisma.guestToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { ticket: { include } },
  });
  if (!link || link.revokedAt || link.expiresAt <= new Date()) throw invalidLink();
  return link;
}

async function getTracking(token) {
  const link = await findLink(token, {
    shop: { select: { name: true, phone: true, email: true, address: true, city: true, status: true } },
    statusHistory: { where: { customerVisible: true }, orderBy: { createdAt: 'asc' } },
    approvals: { orderBy: { createdAt: 'desc' }, take: 1, include: { messages: { orderBy: { createdAt: 'asc' } } } },
  });

  const t = link.ticket;
  const timeline = t.statusHistory.map((h) => ({ status: h.toStatus, message: h.reason, at: h.createdAt }));
  return {
    shop: { name: t.shop.name, phone: t.shop.phone, email: t.shop.email, address: t.shop.address, city: t.shop.city },
    ticket: {
      publicRef: t.publicRef,
      status: t.status,
      isClosed: CLOSED_STATUSES.includes(t.status),
      deviceCategory: t.deviceCategory,
      brand: t.brand,
      model: t.model,
      reportedIssue: t.reportedIssue,
      receivedAt: t.createdAt,
      updatedAt: t.updatedAt,
      deviceReturnedAt: t.deviceReturnedAt,
    },
    timeline,
    // The latest approval request and its conversation (what the shop asked, the customer's answer).
    approval: approvals.customerView(t.approvals[0]),
    linkExpiresAt: link.expiresAt,
  };
}

// Customer answers from the tracking page. The token is the only key, as for viewing.
async function approve(token, ip) {
  await approvals.customerApprove(await findLink(token), ip);
  return getTracking(token);
}

async function decline(token, reason, ip) {
  await approvals.customerDecline(await findLink(token), reason, ip);
  return getTracking(token);
}

async function partsProvided(token, ip) {
  await approvals.customerProvidedParts(await findLink(token), ip);
  return getTracking(token);
}

async function sendMessage(token, body, ip) {
  await approvals.customerMessage(await findLink(token), body, ip);
  return getTracking(token);
}

module.exports = { getTracking, approve, decline, partsProvided, sendMessage };
