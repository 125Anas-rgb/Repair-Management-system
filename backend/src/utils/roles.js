/**
 * Turns a membership into a list of roles, e.g. ['SHOP_ADMIN', 'TECHNICIAN'].
 * - SHOP_ADMIN: the one member whose user is the shop's primary admin (one per shop).
 *   The admin manages staff and shop details, can see every ticket and can close one that has a
 *   problem. Ticket work itself needs a work role.
 * - FRONT_DESK / TECHNICIAN: work roles stored as flags on the membership; anyone can have one,
 *   both, or (only the admin) none.
 */
function memberRoles(member, shop) {
  const isAdmin = shop.primaryAdminId === member.userId;
  const roles = [];
  if (isAdmin) roles.push('SHOP_ADMIN');
  if (member.isFrontDesk) roles.push('FRONT_DESK');
  if (member.isTechnician) roles.push('TECHNICIAN');
  return roles;
}

/** Work roles chosen in a form → membership flags. */
const flagsFromRoles = (roles = []) => ({
  isFrontDesk: roles.includes('FRONT_DESK'),
  isTechnician: roles.includes('TECHNICIAN'),
});

module.exports = { memberRoles, flagsFromRoles };
