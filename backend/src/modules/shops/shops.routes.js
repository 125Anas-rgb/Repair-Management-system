const express = require('express');
const rateLimit = require('express-rate-limit');
const { z, fullName, phone, mobilePhone, optionalEmail, requiredEmail, password } = require('../../utils/validators');
const { validate } = require('../../middleware/validate');
const { requireAuth, requireRole } = require('../../middleware/auth');
const { asyncHandler } = require('../../utils/http');
const env = require('../../config/env');
const service = require('./shops.service');

const router = express.Router();

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  skip: () => env.nodeEnv === 'test',
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many registrations from this network. Try again later.' } },
});

const text = (label, max) =>
  z
    .string({ required_error: `Enter the ${label}.` })
    .trim()
    .min(2, `Enter the ${label}.`)
    .max(max, `The ${label} is too long.`);

const optionalRegNo = z
  .union([z.literal(''), z.null(), z.string().trim().max(60, 'Registration number is too long.')])
  .optional()
  .transform((v) => (v === undefined ? undefined : v || null)); // missing stays missing; empty becomes null

const shopFields = {
  name: text('shop name', 150),
  businessRegNo: optionalRegNo,
  phone,
  email: requiredEmail,
  address: text('address', 255),
  city: text('city', 80),
};

const shopSchema = z.object(shopFields);

// Public registration: shop + new admin account.
const registerSchema = z.object({
  shop: shopSchema,
  admin: z.object({ fullName, phone: mobilePhone, email: optionalEmail, password }),
  alsoFrontDesk: z.boolean().optional(), // owner also works at the counter (books tickets)
  alsoTechnician: z.boolean().optional(), // owner also repairs devices
});

// Signed-in user without a shop: only the shop is needed (FR-72).
const registerAsUserSchema = z.object({
  shop: shopSchema,
  alsoFrontDesk: z.boolean().optional(),
  alsoTechnician: z.boolean().optional(),
});

const transferSchema = z.object({
  newAdminMemberId: z.string({ required_error: 'Choose the new shop admin.' }).uuid('Choose the new shop admin.'),
  password: z.string({ required_error: 'Enter your password.' }).min(1, 'Enter your password.'),
  after: z.enum(['FRONT_DESK', 'TECHNICIAN', 'BOTH', 'LEAVE'], {
    errorMap: () => ({ message: 'Choose what you will be after the change.' }),
  }),
});

const updateSchema = z
  .object(Object.fromEntries(Object.entries(shopFields).map(([k, v]) => [k, v.optional()])))
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

// Public: register a new shop and its admin account (FR-63 to FR-68).
router.post(
  '/register',
  registerLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.registerShop(req.body, null, req.ip));
  }),
);

// Signed in: register a shop for the current account (FR-72).
router.post(
  '/',
  requireAuth,
  validate(registerAsUserSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.registerShop(req.body, req.user.id, req.ip));
  }),
);

// Current shop details, for every staff role.
router.get(
  '/me',
  requireAuth,
  requireRole('SHOP_ADMIN', 'FRONT_DESK', 'TECHNICIAN'),
  asyncHandler(async (req, res) => {
    res.json(await service.getShop(req.user.shopId));
  }),
);

// Edit shop profile: admin only (FR-73).
router.patch(
  '/me',
  requireAuth,
  requireRole('SHOP_ADMIN'),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.updateShop(req.user.shopId, req.body, req.user.id, req.ip));
  }),
);

// Change shop admin: current admin only, password required.
router.post(
  '/me/transfer-admin',
  requireAuth,
  requireRole('SHOP_ADMIN'),
  validate(transferSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.transferAdmin(req.user, req.body, req.ip));
  }),
);

module.exports = router;
