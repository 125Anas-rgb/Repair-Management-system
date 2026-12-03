const express = require('express');
const rateLimit = require('express-rate-limit');
const { z, password } = require('../../utils/validators');
const { validate } = require('../../middleware/validate');
const { requireAuth } = require('../../middleware/auth');
const { asyncHandler } = require('../../utils/http');
const env = require('../../config/env');
const service = require('./auth.service');

const router = express.Router();

// Slow down password guessing (NFR-03).
const limiter = (limit, message) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    skip: () => env.nodeEnv === 'test', // automated tests sign in many times
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'TOO_MANY_REQUESTS', message } },
  });
const loginLimiter = limiter(20, 'Too many sign-in attempts. Try again in 15 minutes.');
const resetLimiter = limiter(5, 'Too many reset requests. Try again in 15 minutes.');

const identifier = z
  .string({ required_error: 'Enter your phone number or email.' })
  .trim()
  .min(1, 'Enter your phone number or email.');

// `email` is still accepted from older app versions and mapped to `identifier`.
const loginSchema = z
  .object({
    identifier: identifier.optional(),
    email: z.string().trim().optional(),
    password: z.string({ required_error: 'Enter your password.' }).min(1, 'Enter your password.'),
    shopId: z.string().uuid().optional(),
  })
  .transform(({ email, ...rest }) => ({ ...rest, identifier: rest.identifier || email }))
  .refine((v) => Boolean(v.identifier), { message: 'Enter your phone number or email.', path: ['identifier'] });

const refreshSchema = z.object({
  refreshToken: z.string().min(20),
  shopId: z.string().uuid().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string({ required_error: 'Enter your current password.' }).min(1, 'Enter your current password.'),
  newPassword: password,
});

const forgotSchema = z.object({ identifier });

const resetSchema = z.object({
  token: z.string({ required_error: 'Reset link is missing its token.' }).min(20, 'Reset link is not valid.'),
  newPassword: password,
});

router.post(
  '/login',
  loginLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.login(req.body, req.ip));
  }),
);

router.post(
  '/refresh',
  validate(refreshSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.refresh(req.body));
  }),
);

router.post(
  '/logout',
  validate(refreshSchema),
  asyncHandler(async (req, res) => {
    await service.logout(req.body);
    res.status(204).end();
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await service.me(req.user));
  }),
);

router.post(
  '/change-password',
  requireAuth,
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.changePassword(req.user, req.body, req.ip));
  }),
);

router.post(
  '/forgot-password',
  resetLimiter,
  validate(forgotSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.forgotPassword(req.body));
  }),
);

router.post(
  '/reset-password',
  resetLimiter,
  validate(resetSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.resetPassword(req.body, req.ip));
  }),
);

module.exports = router;
