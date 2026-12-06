/**
 * Intake photos (FR-11).
 * - Files are kept in backend/uploads/<shopId>/<ticketId>/, never in a public folder.
 * - They are served only through an API route that checks the user may see the ticket.
 * - The real file type is checked from its first bytes, not from the name the browser sends.
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const prisma = require('../../db');
const { badRequest, notFound } = require('../../utils/http');
const { audit } = require('../../utils/audit');
const { PHOTO_LIMITS, CLOSED_STATUSES } = require('../../config/constants');
const { visibleWhere } = require('./tickets.service');

const UPLOAD_ROOT = path.join(__dirname, '..', '..', '..', 'uploads');

/** Detect JPEG, PNG or WebP from the file's first bytes ("magic numbers"). */
function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

async function addPhotos(ctx, ticketId, files, ip) {
  const ticket = await prisma.repairTicket.findFirst({
    where: { id: ticketId, shopId: ctx.shopId },
    include: { _count: { select: { photos: true } } },
  });
  if (!ticket) throw notFound('Ticket not found.');
  if (CLOSED_STATUSES.includes(ticket.status)) throw badRequest('Photos cannot be added to a closed ticket.');
  if (!files || files.length === 0) throw badRequest('Choose at least one photo.');
  if (ticket._count.photos + files.length > PHOTO_LIMITS.perTicket) {
    throw badRequest(`A ticket can have at most ${PHOTO_LIMITS.perTicket} photos (it has ${ticket._count.photos}).`);
  }

  // Check every file before saving any.
  const checked = files.map((f) => {
    const type = detectImageType(f.buffer);
    if (!type) throw badRequest(`"${f.originalname}" is not a JPEG, PNG or WebP image.`);
    return { file: f, type };
  });

  const dir = path.join(UPLOAD_ROOT, ctx.shopId, ticketId);
  await fs.mkdir(dir, { recursive: true });
  const saved = [];
  try {
    for (const { file, type } of checked) {
      const fileName = `${crypto.randomUUID()}.${type.ext}`;
      // eslint-disable-next-line no-await-in-loop
      await fs.writeFile(path.join(dir, fileName), file.buffer);
      saved.push({ fileName, file, type });
    }
    await prisma.$transaction(async (tx) => {
      await tx.ticketPhoto.createMany({
        data: saved.map(({ fileName, file, type }) => ({
          shopId: ctx.shopId,
          ticketId,
          fileName,
          originalName: file.originalname.slice(0, 255),
          mimeType: type.mime,
          sizeBytes: file.size,
          uploadedById: ctx.id,
        })),
      });
      await audit(
        { shopId: ctx.shopId, actorId: ctx.id, action: 'PHOTOS_ADDED', entity: 'repair_ticket', entityId: ticketId, details: { count: saved.length }, ip },
        tx,
      );
    });
  } catch (err) {
    // Do not leave files behind if the database step fails.
    await Promise.all(saved.map(({ fileName }) => fs.rm(path.join(dir, fileName), { force: true })));
    throw err;
  }
  return { added: saved.length };
}

/** Returns the file path and type for a photo the user may see (technicians: only their tickets). */
async function getPhotoFile(ctx, ticketId, photoId) {
  const photo = await prisma.ticketPhoto.findFirst({
    where: { id: photoId, ticketId, ticket: visibleWhere(ctx) },
  });
  if (!photo) throw notFound('Photo not found.');
  return { filePath: path.join(UPLOAD_ROOT, photo.shopId, photo.ticketId, photo.fileName), mimeType: photo.mimeType };
}

async function deletePhoto(ctx, ticketId, photoId, ip) {
  const photo = await prisma.ticketPhoto.findFirst({ where: { id: photoId, ticketId, shopId: ctx.shopId }, include: { ticket: true } });
  if (!photo) throw notFound('Photo not found.');
  if (CLOSED_STATUSES.includes(photo.ticket.status)) throw badRequest('Photos of a closed ticket cannot be removed.');
  await prisma.$transaction(async (tx) => {
    await tx.ticketPhoto.delete({ where: { id: photoId } });
    await audit({ shopId: ctx.shopId, actorId: ctx.id, action: 'PHOTO_DELETED', entity: 'repair_ticket', entityId: ticketId, details: { photoId }, ip }, tx);
  });
  await fs.rm(path.join(UPLOAD_ROOT, photo.shopId, photo.ticketId, photo.fileName), { force: true });
}

module.exports = { addPhotos, getPhotoFile, deletePhoto, detectImageType, UPLOAD_ROOT };
