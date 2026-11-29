// Display labels and helpers for roles, shared by several pages.

export const ROLE_LABEL = { SHOP_ADMIN: 'Shop admin', FRONT_DESK: 'Front desk', TECHNICIAN: 'Technician' };

/** True if the user has any of the given roles. */
export const hasRole = (roles = [], ...wanted) => roles.some((r) => wanted.includes(r));

/**
 * One readable label for a list of roles:
 * ['SHOP_ADMIN','FRONT_DESK','TECHNICIAN'] → 'Shop admin · Technician'
 * ['FRONT_DESK','TECHNICIAN'] → 'Front desk + Technician'
 */
export function rolesLabel(roles = []) {
  if (roles.includes('SHOP_ADMIN')) return roles.includes('TECHNICIAN') ? 'Shop admin · Technician' : 'Shop admin';
  const fd = roles.includes('FRONT_DESK');
  const tech = roles.includes('TECHNICIAN');
  if (fd && tech) return 'Front desk + Technician';
  if (fd) return 'Front desk';
  if (tech) return 'Technician';
  return 'No role';
}

/** Choices for a staff member's work (a shop's single admin is changed separately). */
export const WORK_CHOICES = [
  { value: 'FRONT_DESK', label: 'Front desk', text: 'Customers, ticket intake, pickup' },
  { value: 'TECHNICIAN', label: 'Technician', text: 'Repairs devices, can be assigned tickets' },
  { value: 'BOTH', label: 'Both', text: 'Small shops: does front desk and repairs' },
];

export const choiceToRoles = (choice) => (choice === 'BOTH' ? ['FRONT_DESK', 'TECHNICIAN'] : [choice]);

export function rolesToChoice(roles = []) {
  const fd = roles.includes('FRONT_DESK');
  const tech = roles.includes('TECHNICIAN');
  if (fd && tech) return 'BOTH';
  return tech ? 'TECHNICIAN' : 'FRONT_DESK';
}

export const ROLE_FILTERS = [
  { value: '', label: 'All roles' },
  { value: 'SHOP_ADMIN', label: 'Shop admin' },
  { value: 'FRONT_DESK', label: 'Front desk' },
  { value: 'TECHNICIAN', label: 'Technician' },
];
