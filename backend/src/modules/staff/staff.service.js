const prisma = require('../../db');
const { badRequest, conflict, notFound } = require('../../utils/http');
const { audit } = require('../../utils/audit');
const { memberRoles, flagsFromRoles } = require('../../utils/roles');
const { hashPassword, revokeAllSessions } = require('../auth/auth.service');

const toStaff = (m, shop, currentUserId) => ({
  memberId: m.id,
  userId: m.user.id,
  fullName: m.user.fullName,
  phone: m.user.phone,
  email: m.user.email,
  roles: memberRoles(m, shop),
  isAdmin: shop.primaryAdminId === m.user.id,
  isActive: m.isActive,
  mustChangePassword: m.user.mustChangePassword,
  lastLoginAt: m.user.lastLoginAt,
  createdAt: m.createdAt,
  isYou: m.user.id === currentUserId,
});

async function loadMember(shopId, memberId) {
  // Filtering by shopId means an admin can never touch another shop's staff (NFR-13).
  const member = await prisma.shopMember.findFirst({ where: { id: memberId, shopId }, include: { user: true } });
  if (!member) throw notFound('Staff member not found.');
  return member;
}

/** List staff of the current shop, optionally filtered by role and active status (FR-69). */
async function listStaff(ctx, { role, status = 'all' }) {
  const shop = await prisma.shop.findUnique({ where: { id: ctx.shopId } });
  const where = { shopId: ctx.shopId };
  // Work-role groups do not overlap: "Both" is its own group (FR-69).
  if (role === 'SHOP_ADMIN') where.userId = shop.primaryAdminId;
  if (role === 'FRONT_DESK') Object.assign(where, { isFrontDesk: true, isTechnician: false });
  if (role === 'TECHNICIAN') Object.assign(where, { isTechnician: true, isFrontDesk: false });
  if (role === 'BOTH') Object.assign(where, { isFrontDesk: true, isTechnician: true });
  if (status === 'active') where.isActive = true;
  if (status === 'inactive') where.isActive = false;

  const members = await prisma.shopMember.findMany({
    where,
    include: { user: true },
    orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
  });
  // Admin first, then everyone else in the order they joined.
  return members
    .map((m) => toStaff(m, shop, ctx.id))
    .sort((a, b) => Number(b.isAdmin) - Number(a.isAdmin) || Number(b.isActive) - Number(a.isActive));
}

/**
 * Add a staff account (FR-06, FR-70) as front desk, technician, or both.
 * The admin sets a temporary password; the new user must change it at first sign-in.
 * Staff can never be created as admin: a shop has exactly one, changed only by transfer.
 */
async function createStaff(ctx, input, ip) {
  const fields = {};
  if (await prisma.user.findUnique({ where: { phone: input.phone } })) {
    fields.phone = 'This phone number already has an account.';
  }
  if (input.email && (await prisma.user.findUnique({ where: { email: input.email } }))) {
    fields.email = 'This email already has an account.';
  }
  if (Object.keys(fields).length) throw conflict('This person already has an account.', { fields });

  const member = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        fullName: input.fullName,
        phone: input.phone,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        mustChangePassword: true,
      },
    });
    const created = await tx.shopMember.create({
      data: { shopId: ctx.shopId, userId: user.id, ...flagsFromRoles(input.roles), createdBy: ctx.id },
      include: { user: true },
    });
    await audit(
      {
        shopId: ctx.shopId,
        actorId: ctx.id,
        action: 'STAFF_CREATED',
        entity: 'shop_member',
        entityId: created.id,
        details: { fullName: user.fullName, phone: user.phone, roles: input.roles },
        ip,
      },
      tx,
    );
    return created;
  });

  const shop = await prisma.shop.findUnique({ where: { id: ctx.shopId } });
  return toStaff(member, shop, ctx.id);
}

/**
 * Edit a staff member: name, phone, email, work roles, or active status (FR-07, FR-70).
 * - Staff need at least one work role (front desk and/or technician).
 * - The admin's work roles only decide whether they also work as technician;
 *   front desk access is always part of being admin.
 * - The admin cannot be deactivated; use "Change shop admin" first.
 */
async function updateStaff(ctx, memberId, changes, ip) {
  const member = await loadMember(ctx.shopId, memberId);
  const shop = await prisma.shop.findUnique({ where: { id: ctx.shopId } });
  const isAdmin = shop.primaryAdminId === member.userId;

  if (changes.roles !== undefined && !isAdmin && changes.roles.length === 0) {
    throw badRequest('Choose front desk, technician, or both.', { fields: { roles: 'Choose front desk, technician, or both.' } });
  }
  if (changes.isActive === false && member.isActive) {
    if (member.userId === ctx.id) throw badRequest('You cannot deactivate your own account.');
    if (isAdmin) throw badRequest('The shop admin cannot be deactivated. Change the shop admin first.');
  }

  const fields = {};
  if (changes.phone && changes.phone !== member.user.phone) {
    const taken = await prisma.user.findUnique({ where: { phone: changes.phone } });
    if (taken) fields.phone = 'This phone number already has an account.';
  }
  if (changes.email && changes.email !== member.user.email) {
    const taken = await prisma.user.findUnique({ where: { email: changes.email } });
    if (taken) fields.email = 'This email already has an account.';
  }
  if (Object.keys(fields).length) throw conflict('These details belong to another account.', { fields });

  const userData = {};
  const changed = {};
  for (const key of ['fullName', 'phone', 'email']) {
    if (changes[key] !== undefined && changes[key] !== member.user[key]) {
      userData[key] = changes[key];
      changed[key] = { from: member.user[key], to: changes[key] };
    }
  }

  const memberData = {};
  if (changes.roles !== undefined) {
    // The admin may also work as front desk, technician, both, or neither.
    const flags = flagsFromRoles(changes.roles);
    if (flags.isFrontDesk !== member.isFrontDesk || flags.isTechnician !== member.isTechnician) {
      Object.assign(memberData, flags);
      changed.roles = { from: memberRoles(member, shop), to: memberRoles({ ...member, ...flags }, shop) };
    }
  }
  if (changes.isActive !== undefined && changes.isActive !== member.isActive) {
    memberData.isActive = changes.isActive;
    changed.isActive = { from: member.isActive, to: changes.isActive };
  }

  if (Object.keys(changed).length) {
    await prisma.$transaction(async (tx) => {
      if (Object.keys(userData).length) await tx.user.update({ where: { id: member.userId }, data: userData });
      if (Object.keys(memberData).length) await tx.shopMember.update({ where: { id: member.id }, data: memberData });
      // A deactivated member is signed out of this shop at once (FR-07).
      if (changes.isActive === false) {
        await tx.refreshToken.updateMany({
          where: { userId: member.userId, shopId: ctx.shopId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      const action = changes.isActive === false ? 'STAFF_DEACTIVATED' : changes.isActive === true ? 'STAFF_REACTIVATED' : 'STAFF_UPDATED';
      await audit({ shopId: ctx.shopId, actorId: ctx.id, action, entity: 'shop_member', entityId: member.id, details: changed, ip }, tx);
    });
  }

  const updated = await loadMember(ctx.shopId, memberId);
  return toStaff(updated, shop, ctx.id);
}

/**
 * Admin sets a temporary password for a staff member who forgot theirs.
 * Their sessions end and they must choose a new password at next sign-in.
 */
async function resetStaffPassword(ctx, memberId, { newPassword }, ip) {
  const member = await loadMember(ctx.shopId, memberId);
  if (member.userId === ctx.id) throw badRequest('Use "Change password" for your own account.');

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: member.userId },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: true },
    });
    await revokeAllSessions(member.userId, tx);
    await audit(
      { shopId: ctx.shopId, actorId: ctx.id, action: 'STAFF_PASSWORD_RESET', entity: 'shop_member', entityId: member.id, ip },
      tx,
    );
  });
  return { message: `Temporary password set. ${member.user.fullName} must change it at next sign-in.` };
}

module.exports = { listStaff, createStaff, updateStaff, resetStaffPassword };
