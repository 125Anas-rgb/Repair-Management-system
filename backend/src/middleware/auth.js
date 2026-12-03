const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../db');
const { HttpError, unauthorized, forbidden } = require('../utils/http');
const { memberRoles } = require('../utils/roles');

// While a user must change an admin-set password, only these calls are allowed.
const ALLOWED_BEFORE_PASSWORD_CHANGE = ['/api/v1/auth/me', '/api/v1/auth/change-password'];

/**
 * Checks the Bearer access token and loads the user's current shop membership.
 * Sets req.user = { id, fullName, email, platformRole, shopId, roles, isAdmin }.
 */
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized('Missing access token.');

    let payload;
    try {
      payload = jwt.verify(token, env.jwt.accessSecret);
    } catch (err) {
      throw unauthorized(err.name === 'TokenExpiredError' ? 'Access token expired.' : 'Invalid access token.');
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive) throw unauthorized('Account is not active.');

    const path = `${req.baseUrl}${req.path}`.replace(/\/$/, '');
    if (user.mustChangePassword && !ALLOWED_BEFORE_PASSWORD_CHANGE.includes(path)) {
      throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', 'Please choose a new password first.');
    }

    req.user = {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      platformRole: user.platformRole,
      shopId: null,
      roles: [],
      isAdmin: false,
    };

    // Membership is re-checked on every request, so a deactivated staff account loses access at once.
    if (payload.shopId) {
      const member = await prisma.shopMember.findFirst({
        where: { shopId: payload.shopId, userId: user.id, isActive: true },
        include: { shop: { select: { primaryAdminId: true } } },
      });
      if (member) {
        req.user.shopId = member.shopId;
        req.user.roles = memberRoles(member, member.shop);
        req.user.isAdmin = req.user.roles.includes('SHOP_ADMIN');
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Allow a request if the user has ANY of the listed shop roles (FR-05, FR-07).
 * e.g. requireRole('SHOP_ADMIN', 'FRONT_DESK') lets in the admin and anyone working front desk.
 */
const requireRole = (...allowed) => (req, res, next) => {
  if (!req.user) return next(unauthorized());
  if (!req.user.shopId) return next(forbidden('Register or join a shop first.'));
  if (!req.user.roles.some((r) => allowed.includes(r))) return next(forbidden());
  return next();
};

const requirePlatformOwner = (req, res, next) => {
  if (req.user?.platformRole !== 'PLATFORM_OWNER') return next(forbidden());
  return next();
};

module.exports = { requireAuth, requireRole, requirePlatformOwner };
