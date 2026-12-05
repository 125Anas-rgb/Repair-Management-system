const express = require('express');
const { z, fullName, optionalEmail, uuid } = require('../../utils/validators');
const { validate } = require('../../middleware/validate');
const { requireAuth, requireRole } = require('../../middleware/auth');
const { asyncHandler } = require('../../utils/http');
const service = require('./customers.service');

const router = express.Router();
// Customers are handled at the counter: admin and front desk.
// Customers are counter work: front desk only (the shop admin too, if they also work front desk).
router.use(requireAuth, requireRole('FRONT_DESK'));

const lookupQuery = z.object({ phone: z.string({ required_error: 'Enter a phone number.' }).trim().min(3) });
const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
const updateSchema = z
  .object({ fullName: fullName.optional(), email: optionalEmail })
  .refine((v) => v.fullName !== undefined || v.email !== undefined, { message: 'Nothing to update.' });

router.get(
  '/lookup',
  validate(lookupQuery, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await service.lookupByPhone(req.user, req.query.phone));
  }),
);

router.get(
  '/',
  validate(listQuery, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await service.listCustomers(req.user, req.query));
  }),
);

router.patch(
  '/:id',
  validate(z.object({ id: uuid }), 'params'),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.updateCustomer(req.user, req.params.id, req.body, req.ip));
  }),
);

module.exports = router;
