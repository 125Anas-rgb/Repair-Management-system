const express = require('express');
const rateLimit = require('express-rate-limit');
const { asyncHandler } = require('../../utils/http');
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

module.exports = router;
