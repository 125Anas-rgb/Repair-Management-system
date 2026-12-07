// Display labels and helpers for roles, shared by several pages.

export const ROLE_LABEL = { SHOP_ADMIN: 'Shop admin', FRONT_DESK: 'Front desk', TECHNICIAN: 'Technician' };

/** True if the user has any of the given roles. */
export const hasRole = (roles = [], ...wanted) => roles.some((r) => wanted.includes(r));

/**
 * One readable label for a list of roles:
 * ['SHOP_ADMIN','FRONT_DESK','TECHNICIAN'] → 'Shop admin · Front desk + Technician'
 * ['FRONT_DESK','TECHNICIAN'] → 'Front desk + Technician'
 */
export function rolesLabel(roles = []) {
  const fd = roles.includes('FRONT_DESK');
  const tech = roles.includes('TECHNICIAN');
  const work = fd && tech ? 'Front desk + Technician' : fd ? 'Front desk' : tech ? 'Technician' : '';
  if (roles.includes('SHOP_ADMIN')) return work ? `Shop admin · ${work}` : 'Shop admin';
  return work || 'No role';
}

/** Choices for a staff member's work (a shop's single admin is changed separately). */
export const WORK_CHOICES = [
  { value: 'FRONT_DESK', label: 'Front desk', text: 'Device intake/pickup, creates tickets' },
  { value: 'TECHNICIAN', label: 'Technician', text: 'Repairs devices, are assigned tickets' },
  { value: 'BOTH', label: 'Both', text: 'Both front desk and technician roles' },
];

export const choiceToRoles = (choice) => (choice === 'BOTH' ? ['FRONT_DESK', 'TECHNICIAN'] : [choice]);

export function rolesToChoice(roles = []) {
  const fd = roles.includes('FRONT_DESK');
  const tech = roles.includes('TECHNICIAN');
  if (fd && tech) return 'BOTH';
  return tech ? 'TECHNICIAN' : 'FRONT_DESK';
}

// Separate groups: "Front desk" and "Technician" mean only that role; people who do both are under "Both".
// No "Shop admin" filter: there is one admin and their card is always at the top of the list.
export const ROLE_FILTERS = [
  { value: '', label: 'All roles' },
  { value: 'FRONT_DESK', label: 'Front desk' },
  { value: 'TECHNICIAN', label: 'Technician' },
  { value: 'BOTH', label: 'Both' },
];
