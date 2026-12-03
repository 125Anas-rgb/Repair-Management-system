/**
 * Turns a membership into a list of roles, e.g. ['SHOP_ADMIN', 'TECHNICIAN'].
 * - SHOP_ADMIN: the one member whose user is the shop's primary admin (one per shop).
 *   The admin can do everything front desk can, so FRONT_DESK is always included for them.
 * - FRONT_DESK / TECHNICIAN: work roles stored as flags on the membership; a member can have both.
 */
function memberRoles(member, shop) {
  const isAdmin = shop.primaryAdminId === member.userId;
  const roles = [];
  if (isAdmin) roles.push('SHOP_ADMIN');
  if (member.isFrontDesk || isAdmin) roles.push('FRONT_DESK');
  if (member.isTechnician) roles.push('TECHNICIAN');
  return roles;
}

/** Work roles chosen in a form → membership flags. */
const flagsFromRoles = (roles = []) => ({
  isFrontDesk: roles.includes('FRONT_DESK'),
  isTechnician: roles.includes('TECHNICIAN'),
});

module.exports = { memberRoles, flagsFromRoles };
