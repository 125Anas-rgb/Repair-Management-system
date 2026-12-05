const prisma = require('../../db');
const { notFound } = require('../../utils/http');
const { audit } = require('../../utils/audit');
const { normalizePhone } = require('../../utils/phone');

const toCustomer = (c) => ({
  id: c.id,
  fullName: c.fullName,
  phone: c.phone,
  email: c.email,
  createdAt: c.createdAt,
  ticketCount: c._count?.tickets,
});

/**
 * Find a customer of this shop by phone, so the intake form can fill in their details (FR-16).
 * Returns { customer: null } for a new customer.
 */
async function lookupByPhone(ctx, phone) {
  const customer = await prisma.customer.findUnique({
    where: { shopId_phone: { shopId: ctx.shopId, phone: normalizePhone(phone) } },
    include: {
      _count: { select: { tickets: true } },
      tickets: {
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true, publicRef: true, status: true, brand: true, model: true, createdAt: true },
      },
    },
  });
  if (!customer) return { customer: null, recentTickets: [] };
  return { customer: toCustomer(customer), recentTickets: customer.tickets };
}

/** Customers of this shop, newest first, optionally filtered by name or phone. */
async function listCustomers(ctx, { q, page = 1, pageSize = 20 }) {
  const where = { shopId: ctx.shopId };
  if (q) {
    const digits = q.replace(/\D/g, '');
    where.OR = [{ fullName: { contains: q, mode: 'insensitive' } }];
    if (digits.length >= 3) where.OR.push({ phone: { contains: digits.replace(/^0/, '') } });
  }
  const [items, total] = await Promise.all([
    prisma.customer.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { tickets: true } } },
    }),
    prisma.customer.count({ where }),
  ]);
  return { items: items.map(toCustomer), total, page, pageSize };
}

/** Correct a customer's name or email. The phone is their identity in the shop, so it is not edited here. */
async function updateCustomer(ctx, id, changes, ip) {
  const before = await prisma.customer.findFirst({ where: { id, shopId: ctx.shopId } });
  if (!before) throw notFound('Customer not found.');

  const changed = {};
  for (const key of ['fullName', 'email']) {
    if (changes[key] !== undefined && changes[key] !== before[key]) changed[key] = { from: before[key], to: changes[key] };
  }
  if (Object.keys(changed).length) {
    await prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id },
        data: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to])),
      });
      await audit({ shopId: ctx.shopId, actorId: ctx.id, action: 'CUSTOMER_UPDATED', entity: 'customer', entityId: id, details: changed, ip }, tx);
    });
  }
  const after = await prisma.customer.findUnique({ where: { id }, include: { _count: { select: { tickets: true } } } });
  return toCustomer(after);
}

module.exports = { lookupByPhone, listCustomers, updateCustomer, toCustomer };
