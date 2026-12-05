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

// One answer for wrong, expired and revoked links, so a guesser learns nothing.
const invalidLink = () =>
  new HttpError(404, 'TRACKING_LINK_INVALID', 'This tracking link is not valid or has expired. Ask the shop for a new one.');

async function getTracking(token) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw invalidLink();

  const link = await prisma.guestToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: {
      ticket: {
        include: {
          shop: { select: { name: true, phone: true, email: true, address: true, city: true, status: true } },
          statusHistory: { where: { customerVisible: true }, orderBy: { createdAt: 'asc' } },
        },
      },
    },
  });
  if (!link || link.revokedAt || link.expiresAt <= new Date()) throw invalidLink();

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
    linkExpiresAt: link.expiresAt,
  };
}

module.exports = { getTracking };
