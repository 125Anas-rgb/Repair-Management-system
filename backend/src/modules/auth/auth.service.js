const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../../db');
const env = require('../../config/env');
const { newRefreshToken, sha256 } = require('../../utils/ids');
const { normalizePhone } = require('../../utils/phone');
const { unauthorized, badRequest } = require('../../utils/http');
const { audit } = require('../../utils/audit');
const { memberRoles } = require('../../utils/roles');

const BCRYPT_ROUNDS = 10;
const RESET_TOKEN_MINUTES = 30;

const publicUser = (u) => ({
  id: u.id,
  fullName: u.fullName,
  email: u.email,
  phone: u.phone,
  platformRole: u.platformRole,
  mustChangePassword: u.mustChangePassword,
});

const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_ROUNDS);

/**
 * Find a user by email (contains "@") or by phone number in any common format.
 */
function findByIdentifier(identifier, tx = prisma) {
  const value = String(identifier).trim();
  if (value.includes('@')) return tx.user.findUnique({ where: { email: value.toLowerCase() } });
  return tx.user.findUnique({ where: { phone: normalizePhone(value) } });
}

async function getMemberships(userId, tx = prisma) {
  const rows = await tx.shopMember.findMany({
    where: { userId, isActive: true },
    include: { shop: { select: { id: true, shopCode: true, name: true, status: true, primaryAdminId: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((m) => ({
    roles: memberRoles(m, m.shop),
    isAdmin: m.shop.primaryAdminId === m.userId,
    shopId: m.shop.id,
    shopCode: m.shop.shopCode,
    shopName: m.shop.name,
    shopStatus: m.shop.status,
  }));
}

/**
 * Create an access token (short-lived JWT) and a refresh token (random, stored only as a hash).
 */
async function issueTokens(user, shopId, tx = prisma) {
  const accessToken = jwt.sign({ sub: user.id, shopId: shopId || null }, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpires,
  });
  const refreshToken = newRefreshToken();
  await tx.refreshToken.create({
    data: {
      userId: user.id,
      shopId: shopId || null,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + env.jwt.refreshDays * 24 * 60 * 60 * 1000),
    },
  });
  return { accessToken, refreshToken };
}

async function buildSession(user, shopId, tx = prisma) {
  const memberships = await getMemberships(user.id, tx);
  // Use the requested shop if the user belongs to it, otherwise the first one.
  const active = memberships.find((m) => m.shopId === shopId) || memberships[0] || null;
  const tokens = await issueTokens(user, active?.shopId, tx);
  return { ...tokens, user: publicUser(user), memberships, activeShop: active };
}

/**
 * Log in with email or phone (FR-02). The same message is used for every failure,
 * so nobody can find out which emails or phones have accounts.
 */
async function login({ identifier, password, shopId }, ip) {
  const user = await findByIdentifier(identifier);
  const ok = user && user.isActive && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) throw unauthorized('Phone/email or password is incorrect.');

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const session = await buildSession(user, shopId);
  await audit({ shopId: session.activeShop?.shopId, actorId: user.id, action: 'LOGIN', entity: 'user', entityId: user.id, ip });
  return session;
}

/**
 * Swap a valid refresh token for a new pair. The old refresh token is revoked (rotation),
 * so a stolen token can be used at most once.
 */
async function refresh({ refreshToken, shopId }) {
  return prisma.$transaction(async (tx) => {
    // Revoke only if still active: two parallel refreshes cannot both succeed.
    const revoked = await tx.refreshToken.updateMany({
      where: { tokenHash: sha256(refreshToken), revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (revoked.count !== 1) throw unauthorized('Session expired. Please sign in again.');

    const row = await tx.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) }, include: { user: true } });
    if (!row.user.isActive) throw unauthorized('Account is not active.');
    return buildSession(row.user, shopId || row.shopId, tx);
  });
}

async function logout({ refreshToken }) {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: sha256(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

async function me(userCtx) {
  const user = await prisma.user.findUnique({ where: { id: userCtx.id } });
  const memberships = await getMemberships(user.id);
  const activeShop = memberships.find((m) => m.shopId === userCtx.shopId) || null;
  return { user: publicUser(user), memberships, activeShop };
}

/** Sign out everywhere: used after any password change. */
const revokeAllSessions = (userId, tx = prisma) =>
  tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });

/**
 * Change your own password (also used for the forced change after an admin-set password).
 * Other devices are signed out; this device gets a fresh session.
 */
async function changePassword(userCtx, { currentPassword, newPassword }, ip) {
  const user = await prisma.user.findUnique({ where: { id: userCtx.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw badRequest('Current password is incorrect.', { fields: { currentPassword: 'Current password is incorrect.' } });
  }
  if (currentPassword === newPassword) {
    throw badRequest('Choose a password different from the current one.', {
      fields: { newPassword: 'Choose a password different from the current one.' },
    });
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false },
    });
    await revokeAllSessions(user.id, tx);
    await audit({ shopId: userCtx.shopId, actorId: user.id, action: 'PASSWORD_CHANGED', entity: 'user', entityId: user.id, ip }, tx);
    return buildSession(updated, userCtx.shopId, tx);
  });
}

/**
 * Start a password reset (FR-04). Always answers the same way, whether or not the account exists.
 * Email/SMS sending comes with notifications (module 9); until then the link is printed in the
 * backend terminal, and returned in the response only in development.
 */
async function forgotPassword({ identifier }) {
  const user = await findByIdentifier(identifier);
  const result = { message: 'If an account exists, a reset link has been sent.' };
  if (!user || !user.isActive) return result;

  const token = newRefreshToken();
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_MINUTES * 60 * 1000),
    },
  });
  const link = `${env.webAppUrl}/reset-password?token=${token}`;
  console.log(`[password reset] ${user.phone}: ${link}`);
  if (env.nodeEnv === 'development') result.devResetLink = link;
  return result;
}

/** Finish a password reset with the one-time token. */
async function resetPassword({ token, newPassword }, ip) {
  return prisma.$transaction(async (tx) => {
    const used = await tx.passwordResetToken.updateMany({
      where: { tokenHash: sha256(token), usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw badRequest('This reset link is invalid or has expired. Request a new one.');

    const row = await tx.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false },
    });
    await revokeAllSessions(row.userId, tx);
    await audit({ actorId: row.userId, action: 'PASSWORD_RESET', entity: 'user', entityId: row.userId, ip }, tx);
    return { message: 'Password updated. You can sign in now.' };
  });
}

module.exports = {
  login,
  refresh,
  logout,
  me,
  changePassword,
  forgotPassword,
  resetPassword,
  buildSession,
  publicUser,
  hashPassword,
  revokeAllSessions,
  findByIdentifier,
};
