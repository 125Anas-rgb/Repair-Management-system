const express = require('express');
const { z, fullName, mobilePhone, optionalEmail, password, uuid } = require('../../utils/validators');
const { SHOP_ROLES, WORK_ROLES } = require('../../config/constants');
const { validate } = require('../../middleware/validate');
const { requireAuth, requireRole } = require('../../middleware/auth');
const { asyncHandler } = require('../../utils/http');
const service = require('./staff.service');

const router = express.Router();
router.use(requireAuth);

// Work roles: FRONT_DESK, TECHNICIAN, or both. SHOP_ADMIN is not allowed here:
// each shop has exactly one admin, changed only with POST /shops/me/transfer-admin.
const workRoles = z
  .array(z.enum(WORK_ROLES, { errorMap: () => ({ message: 'Roles can be front desk and/or technician.' }) }), {
    required_error: 'Choose front desk, technician, or both.',
  })
  .transform((r) => [...new Set(r)]);

const listQuery = z.object({
  role: z.enum([...SHOP_ROLES, 'BOTH']).optional(),
  status: z.enum(['active', 'inactive', 'all']).optional(),
});

const createSchema = z.object({
  fullName,
  phone: mobilePhone,
  email: optionalEmail,
  roles: workRoles.refine((r) => r.length > 0, 'Choose front desk, technician, or both.'),
  password,
});

const updateSchema = z
  .object({
    fullName: fullName.optional(),
    phone: mobilePhone.optional(),
    email: optionalEmail,
    roles: workRoles.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update.' });

const idParams = z.object({ memberId: uuid });
const resetSchema = z.object({ newPassword: password });

// Admin and front desk can list staff (front desk needs technicians for assignment later).
router.get(
  '/',
  requireRole('SHOP_ADMIN', 'FRONT_DESK'),
  validate(listQuery, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await service.listStaff(req.user, req.query));
  }),
);

router.post(
  '/',
  requireRole('SHOP_ADMIN'),
  validate(createSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.createStaff(req.user, req.body, req.ip));
  }),
);

router.patch(
  '/:memberId',
  requireRole('SHOP_ADMIN'),
  validate(idParams, 'params'),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.updateStaff(req.user, req.params.memberId, req.body, req.ip));
  }),
);

router.post(
  '/:memberId/reset-password',
  requireRole('SHOP_ADMIN'),
  validate(idParams, 'params'),
  validate(resetSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.resetStaffPassword(req.user, req.params.memberId, req.body, req.ip));
  }),
);

module.exports = router;
