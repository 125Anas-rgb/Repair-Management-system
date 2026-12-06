const prisma = require('../../db');
const { newShopCode } = require('../../utils/ids');
const bcrypt = require('bcryptjs');
const { badRequest, conflict, notFound } = require('../../utils/http');
const { audit } = require('../../utils/audit');
const { buildSession, hashPassword } = require('../auth/auth.service');
const { flagsFromRoles } = require('../../utils/roles');

// Lower case, single spaces: "City  Mobile Repair " and "city mobile repair" count as the same name (FR-76).
const normalizeText = (value) => value.toLowerCase().replace(/\s+/g, ' ').trim();
const normalizeRegNo = (value) => (value ? value.toUpperCase().replace(/\s+/g, '') : null);

const publicShop = (s) => ({
  id: s.id,
  shopCode: s.shopCode,
  name: s.name,
  businessRegNo: s.businessRegNo,
  phone: s.phone,
  email: s.email,
  address: s.address,
  city: s.city,
  status: s.status,
  primaryAdminId: s.primaryAdminId,
  createdAt: s.createdAt,
});

/**
 * Check that no other shop already uses this phone, email, registration number,
 * or the same name in the same city. Returns field errors, or {} when all is clear (FR-76).
 */
async function findShopConflicts(data, excludeShopId, tx = prisma) {
  const notSelf = excludeShopId ? { id: { not: excludeShopId } } : {};
  const or = [];
  if (data.phone) or.push({ phone: data.phone });
  if (data.email) or.push({ email: data.email });
  if (data.businessRegNo) or.push({ businessRegNo: data.businessRegNo });
  if (data.normalizedName && data.normalizedCity) {
    or.push({ normalizedName: data.normalizedName, normalizedCity: data.normalizedCity });
  }
  if (!or.length) return {};

  const matches = await tx.shop.findMany({ where: { ...notSelf, OR: or } });
  const fields = {};
  for (const m of matches) {
    if (data.phone && m.phone === data.phone) fields.phone = 'A shop with this phone number is already registered.';
    if (data.email && m.email === data.email) fields.email = 'A shop with this email is already registered.';
    if (data.businessRegNo && m.businessRegNo === data.businessRegNo) {
      fields.businessRegNo = 'A shop with this registration number is already registered.';
    }
    if (m.normalizedName === data.normalizedName && m.normalizedCity === data.normalizedCity) {
      fields.name = `A shop called "${m.name}" is already registered in ${m.city}.`;
    }
  }
  return fields;
}

function prepareShopData(shop) {
  const data = { ...shop };
  if (shop.name !== undefined) data.normalizedName = normalizeText(shop.name);
  if (shop.city !== undefined) data.normalizedCity = normalizeText(shop.city);
  if (shop.businessRegNo !== undefined) data.businessRegNo = normalizeRegNo(shop.businessRegNo);
  return data;
}

async function uniqueShopCode(tx) {
  for (let i = 0; i < 5; i += 1) {
    const code = newShopCode();
    // eslint-disable-next-line no-await-in-loop
    if (!(await tx.shop.findUnique({ where: { shopCode: code } }))) return code;
  }
  throw new Error('Could not generate a unique shop code.');
}

/**
 * Register a shop (FR-63 to FR-68). Shop, admin account and SHOP_ADMIN membership are created
 * in ONE transaction: either all exist afterwards or none do (FR-68).
 * - New visitor: `admin` holds the new account's details.
 * - Signed-in user without a shop (FR-72): `currentUserId` is used as the admin instead.
 * `alsoFrontDesk` / `alsoTechnician`: the owner also works at the counter and/or repairs devices
 * (small shops). Without them the admin only manages staff and shop details.
 * Returns a session, so the new admin is signed straight into the new shop.
 */
async function registerShop({ shop, admin, alsoFrontDesk = false, alsoTechnician = false }, currentUserId, ip) {
  const shopData = prepareShopData(shop);

  const shopFields = await findShopConflicts(shopData);
  const adminFields = {};
  if (!currentUserId) {
    const phoneTaken = await prisma.user.findUnique({ where: { phone: admin.phone } });
    if (phoneTaken) adminFields.phone = 'An account with this phone already exists. Sign in first, then register your shop.';
    if (admin.email && (await prisma.user.findUnique({ where: { email: admin.email } }))) {
      adminFields.email = 'An account with this email already exists. Sign in first, then register your shop.';
    }
  }
  if (Object.keys(shopFields).length || Object.keys(adminFields).length) {
    const fields = {};
    for (const [k, v] of Object.entries(shopFields)) fields[`shop.${k}`] = v;
    for (const [k, v] of Object.entries(adminFields)) fields[`admin.${k}`] = v;
    throw conflict('This shop or account is already registered.', { fields });
  }

  return prisma.$transaction(async (tx) => {
    const user = currentUserId
      ? await tx.user.findUnique({ where: { id: currentUserId } })
      : await tx.user.create({
          data: {
            fullName: admin.fullName,
            phone: admin.phone,
            email: admin.email,
            passwordHash: await hashPassword(admin.password),
            lastLoginAt: new Date(), // registering signs them in
          },
        });

    const created = await tx.shop.create({
      data: {
        ...shopData,
        shopCode: await uniqueShopCode(tx),
        status: 'ACTIVE',
        primaryAdminId: user.id,
        members: { create: { userId: user.id, isFrontDesk: Boolean(alsoFrontDesk), isTechnician: Boolean(alsoTechnician) } },
      },
    });

    await audit(
      {
        shopId: created.id,
        actorId: user.id,
        action: 'SHOP_REGISTERED',
        entity: 'shop',
        entityId: created.id,
        details: { shopCode: created.shopCode, name: created.name, city: created.city },
        ip,
      },
      tx,
    );
    const session = await buildSession(user, created.id, tx);
    return { ...session, shop: publicShop(created) };
  });
}

async function getShop(shopId) {
  const shop = await prisma.shop.findUnique({ where: { id: shopId } });
  if (!shop) throw notFound('Shop not found.');
  const [activeStaff, totalStaff] = await Promise.all([
    prisma.shopMember.count({ where: { shopId, isActive: true } }),
    prisma.shopMember.count({ where: { shopId } }),
  ]);
  return { ...publicShop(shop), staffCount: { active: activeStaff, total: totalStaff } };
}

/** Update shop profile (FR-73). Only changed fields are saved; old and new values go to the audit log. */
async function updateShop(shopId, changes, actorId, ip) {
  const before = await prisma.shop.findUnique({ where: { id: shopId } });
  if (!before) throw notFound('Shop not found.');

  const data = prepareShopData(changes);
  // For the name+city check, combine new values with the ones not being changed.
  const check = {
    ...data,
    normalizedName: data.normalizedName ?? before.normalizedName,
    normalizedCity: data.normalizedCity ?? before.normalizedCity,
  };
  const fields = await findShopConflicts(check, shopId);
  if (Object.keys(fields).length) throw conflict('Another shop already uses these details.', { fields });

  const changed = {};
  for (const key of ['name', 'businessRegNo', 'phone', 'email', 'address', 'city']) {
    if (data[key] !== undefined && data[key] !== before[key]) changed[key] = { from: before[key], to: data[key] };
  }
  if (!Object.keys(changed).length) return getShop(shopId);

  await prisma.$transaction(async (tx) => {
    await tx.shop.update({ where: { id: shopId }, data });
    await audit({ shopId, actorId, action: 'SHOP_UPDATED', entity: 'shop', entityId: shopId, details: changed, ip }, tx);
  });
  return getShop(shopId);
}

/**
 * Change shop admin (one admin per shop). Only the current admin can do it, with their password.
 * The new admin must be an active staff member of this shop; they keep their work roles.
 * The old admin chooses what they become: FRONT_DESK, TECHNICIAN, BOTH, or LEAVE the shop.
 * Returns the old admin's new session (activeShop is null if they left).
 */
async function transferAdmin(ctx, { newAdminMemberId, password, after }, ip) {
  const me = await prisma.user.findUnique({ where: { id: ctx.id } });
  if (!(await bcrypt.compare(password, me.passwordHash))) {
    throw badRequest('Password is incorrect.', { fields: { password: 'Password is incorrect.' } });
  }

  const shop = await prisma.shop.findUnique({ where: { id: ctx.shopId } });
  const target = await prisma.shopMember.findFirst({
    where: { id: newAdminMemberId, shopId: ctx.shopId },
    include: { user: true },
  });
  if (!target) throw notFound('Staff member not found.');
  if (target.userId === ctx.id) throw badRequest('You are already the shop admin.');
  if (!target.isActive || !target.user.isActive) throw badRequest('Choose an active staff member.');
  if (target.user.mustChangePassword) {
    throw badRequest(`${target.user.fullName} must sign in and set their own password first.`);
  }

  const leave = after === 'LEAVE';
  const myFlags = leave ? {} : flagsFromRoles(after === 'BOTH' ? ['FRONT_DESK', 'TECHNICIAN'] : [after]);

  return prisma.$transaction(async (tx) => {
    await tx.shop.update({ where: { id: shop.id }, data: { primaryAdminId: target.userId } });
    await tx.shopMember.update({
      where: { shopId_userId: { shopId: shop.id, userId: ctx.id } },
      data: leave ? { isActive: false } : myFlags,
    });
    if (leave) {
      await tx.refreshToken.updateMany({
        where: { userId: ctx.id, shopId: shop.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await audit(
      {
        shopId: shop.id,
        actorId: ctx.id,
        action: 'ADMIN_TRANSFERRED',
        entity: 'shop',
        entityId: shop.id,
        details: { from: { userId: ctx.id, name: me.fullName }, to: { userId: target.userId, name: target.user.fullName }, previousAdminNow: after },
        ip,
      },
      tx,
    );
    const session = await buildSession(me, leave ? null : shop.id, tx);
    return { ...session, newAdmin: { userId: target.userId, fullName: target.user.fullName } };
  });
}

module.exports = { registerShop, getShop, updateShop, transferAdmin, normalizeText };
