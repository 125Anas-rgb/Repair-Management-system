const express = require('express');
const multer = require('multer');
const { z, fullName, mobilePhone, optionalEmail, uuid, requiredText, optionalText } = require('../../utils/validators');
const {
  TICKET_STATUSES,
  TICKET_PRIORITIES,
  DEVICE_CATEGORIES,
  NOTE_KINDS,
  PHOTO_LIMITS,
} = require('../../config/constants');
const { validate } = require('../../middleware/validate');
const { requireAuth, requireRole } = require('../../middleware/auth');
const { asyncHandler } = require('../../utils/http');
const service = require('./tickets.service');
const photos = require('./photos.service');
const workflow = require('./workflow.service');
const approvals = require('./approvals.service');

const router = express.Router();
router.use(requireAuth);

// Counter work (create, edit, cancel, photos, QR, assign, return) is for front desk.
// The shop admin does it only if they also work front desk.
const counter = requireRole('FRONT_DESK');
// Viewing: front desk and the admin see every ticket (the admin read-only); technicians see their assigned tickets.
const staff = requireRole('SHOP_ADMIN', 'FRONT_DESK', 'TECHNICIAN');
const adminOnly = requireRole('SHOP_ADMIN');

// Photos are kept in memory only until they are checked and written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PHOTO_LIMITS.maxBytes, files: PHOTO_LIMITS.perUpload },
});

const category = z.enum(DEVICE_CATEGORIES, { errorMap: () => ({ message: 'Choose a device type.' }) });
const priority = z.enum(TICKET_PRIORITIES, { errorMap: () => ({ message: 'Choose a priority.' }) });
const version = z.number({ required_error: 'Missing ticket version.' }).int().min(1);

const deviceFields = {
  category,
  brand: requiredText('brand', 1, 60),
  model: requiredText('model', 1, 80),
  serialImei: optionalText('serial number / IMEI', 60),
};

const createSchema = z.object({
  customer: z.object({ phone: mobilePhone, fullName, email: optionalEmail }),
  device: z.object(deviceFields),
  reportedIssue: requiredText('problem description', 5, 2000),
  intakeCondition: optionalText('condition notes', 1000),
  accessories: optionalText('accessories', 255),
  priority: priority.default('NORMAL'),
});

const updateSchema = z.object({
  version,
  device: z
    .object({
      category: category.optional(),
      brand: requiredText('brand', 1, 60).optional(),
      model: requiredText('model', 1, 80).optional(),
      serialImei: deviceFields.serialImei,
    })
    .optional(),
  reportedIssue: requiredText('problem description', 5, 2000).optional(),
  intakeCondition: optionalText('condition notes', 1000),
  accessories: optionalText('accessories', 255),
  priority: priority.optional(),
});

const cancelSchema = z.object({
  reason: requiredText('reason', 3, 500),
  version,
});

const assignSchema = z.object({
  technicianId: uuid.nullable(),
  version,
});

const approvalSchema = z.object({
  title: requiredText('what needs approval', 3, 150),
  details: optionalText('details', 1000),
  estimatedCost: z
    .number({ required_error: 'Enter the estimated cost (Rs 0 if free).', invalid_type_error: 'Enter the estimated cost (Rs 0 if free).' })
    .int('Cost must be whole rupees.')
    .min(0, 'Cost cannot be negative.')
    .max(10_000_000, 'Cost looks too high.'),
});

const partsSchema = z.object({
  list: requiredText('parts list', 2, 150),
  details: optionalText('details', 1000),
});

const respondSchema = z.object({
  accept: z.boolean({ required_error: 'Choose accept or decline.' }),
  reason: optionalText('reason', 500),
  version,
});

const approvalMessageSchema = z.object({ body: requiredText('message', 1, 1000) });

const statusSchema = z.object({
  to: z.enum(TICKET_STATUSES, { errorMap: () => ({ message: 'Choose the next status.' }) }),
  message: optionalText('message for the customer', 500),
  testReport: optionalText('test report', 1000),
  approval: approvalSchema.optional(),
  parts: partsSchema.optional(),
  version,
});

const noteSchema = z.object({
  kind: z.enum(NOTE_KINDS, { errorMap: () => ({ message: 'Choose the kind of note.' }) }),
  body: requiredText('note', 2, 4000),
  timeSpentMinutes: z
    .number()
    .int('Time spent must be whole minutes.')
    .min(0, 'Time spent cannot be negative.')
    .max(24 * 60, 'Time spent is at most 24 hours per note.')
    .nullable()
    .optional(),
  partsRequired: optionalText('parts required', 500),
});

const returnSchema = z.object({ version });

const adminCloseSchema = z.object({
  reason: requiredText('reason', 5, 500),
  version,
});

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum([...TICKET_STATUSES, 'OPEN', 'CLOSED']).optional(),
  priority: priority.optional(),
  technician: z.union([z.enum(['none', 'me']), uuid]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

const idParams = z.object({ id: uuid });
const photoParams = z.object({ id: uuid, photoId: uuid });

router.get(
  '/stats',
  staff,
  asyncHandler(async (req, res) => {
    res.json(await service.ticketStats(req.user));
  }),
);

router.get(
  '/technicians',
  counter,
  asyncHandler(async (req, res) => {
    res.json(await workflow.listTechnicians(req.user));
  }),
);

router.get(
  '/',
  staff,
  validate(listQuery, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await service.listTickets(req.user, req.query));
  }),
);

router.post(
  '/',
  counter,
  validate(createSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.createTicket(req.user, req.body, req.ip));
  }),
);

router.get(
  '/:id',
  staff,
  validate(idParams, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await service.getTicket(req.user, req.params.id));
  }),
);

router.patch(
  '/:id',
  counter,
  validate(idParams, 'params'),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.updateTicket(req.user, req.params.id, req.body, req.ip));
  }),
);

router.post(
  '/:id/cancel',
  counter,
  validate(idParams, 'params'),
  validate(cancelSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.cancelTicket(req.user, req.params.id, req.body, req.ip));
  }),
);

router.get(
  '/:id/tracking-link',
  staff,
  validate(idParams, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await service.currentTrackingLink(req.user, req.params.id));
  }),
);

router.post(
  '/:id/tracking-link',
  counter,
  validate(idParams, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await service.regenerateTrackingLink(req.user, req.params.id, req.ip));
  }),
);

router.post(
  '/:id/photos',
  counter,
  validate(idParams, 'params'),
  upload.array('photos', PHOTO_LIMITS.perUpload),
  asyncHandler(async (req, res) => {
    res.status(201).json(await photos.addPhotos(req.user, req.params.id, req.files, req.ip));
  }),
);

router.get(
  '/:id/photos/:photoId',
  staff,
  validate(photoParams, 'params'),
  asyncHandler(async (req, res) => {
    const { filePath, mimeType } = await photos.getPhotoFile(req.user, req.params.id, req.params.photoId);
    res.set('Cache-Control', 'private, max-age=3600');
    res.type(mimeType).sendFile(filePath);
  }),
);

router.delete(
  '/:id/photos/:photoId',
  counter,
  validate(photoParams, 'params'),
  asyncHandler(async (req, res) => {
    await photos.deletePhoto(req.user, req.params.id, req.params.photoId, req.ip);
    res.status(204).end();
  }),
);

// Repair work after intake (Milestone 4)

router.post(
  '/:id/assign',
  counter,
  validate(idParams, 'params'),
  validate(assignSchema),
  asyncHandler(async (req, res) => {
    res.json(await workflow.assignTechnician(req.user, req.params.id, req.body, req.ip));
  }),
);

router.post(
  '/:id/assignment/respond',
  staff,
  validate(idParams, 'params'),
  validate(respondSchema),
  asyncHandler(async (req, res) => {
    res.json(await workflow.respondToAssignment(req.user, req.params.id, req.body, req.ip));
  }),
);

router.post(
  '/:id/status',
  staff,
  validate(idParams, 'params'),
  validate(statusSchema),
  asyncHandler(async (req, res) => {
    res.json(await workflow.changeStatus(req.user, req.params.id, req.body, req.ip));
  }),
);

router.post(
  '/:id/notes',
  staff,
  validate(idParams, 'params'),
  validate(noteSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await workflow.addNote(req.user, req.params.id, req.body, req.ip));
  }),
);

router.post(
  '/:id/approval/messages',
  staff,
  validate(idParams, 'params'),
  validate(approvalMessageSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await approvals.staffMessage(req.user, req.params.id, req.body.body, req.ip));
  }),
);

router.post(
  '/:id/admin-close',
  adminOnly,
  validate(idParams, 'params'),
  validate(adminCloseSchema),
  asyncHandler(async (req, res) => {
    res.json(await workflow.adminClose(req.user, req.params.id, req.body, req.ip));
  }),
);

router.post(
  '/:id/return',
  counter,
  validate(idParams, 'params'),
  validate(returnSchema),
  asyncHandler(async (req, res) => {
    res.json(await workflow.recordReturn(req.user, req.params.id, req.body, req.ip));
  }),
);

module.exports = router;
