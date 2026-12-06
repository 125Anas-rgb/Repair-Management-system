const express = require('express');
const rateLimit = require('express-rate-limit');
const { asyncHandler } = require('../../utils/http');
const { validate } = require('../../middleware/validate');
const { z, requiredText, optionalText } = require('../../utils/validators');
const env = require('../../config/env');
const service = require('./tracking.service');

const router = express.Router();

// Public, no sign-in: limit requests per address so tokens cannot be guessed by brute force (NFR-03).
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  skip: () => env.nodeEnv === 'test',
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Try again in a few minutes.' } },
});

router.get(
  '/:token',
  limiter,
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store'); // the status changes; never show an old copy
    res.json(await service.getTracking(req.params.token));
  }),
);

// Answers and messages: a tighter limit, as they write to the database.
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  skip: () => env.nodeEnv === 'test',
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Try again in a few minutes, or call the shop.' } },
});

router.post(
  '/:token/approval/approve',
  writeLimiter,
  asyncHandler(async (req, res) => {
    res.json(await service.approve(req.params.token, req.ip));
  }),
);

router.post(
  '/:token/approval/decline',
  writeLimiter,
  validate(z.object({ reason: optionalText('reason', 500) })),
  asyncHandler(async (req, res) => {
    res.json(await service.decline(req.params.token, req.body.reason, req.ip));
  }),
);

router.post(
  '/:token/parts/provided',
  writeLimiter,
  asyncHandler(async (req, res) => {
    res.json(await service.partsProvided(req.params.token, req.ip));
  }),
);

router.post(
  '/:token/approval/messages',
  writeLimiter,
  validate(z.object({ body: requiredText('message', 1, 1000) })),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.sendMessage(req.params.token, req.body.body, req.ip));
  }),
);

module.exports = router;
