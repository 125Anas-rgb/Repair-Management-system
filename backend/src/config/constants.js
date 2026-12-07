// Values shared by migrations, validation and business rules.

const SHOP_STATUSES = ['PENDING_VERIFICATION', 'ACTIVE', 'CLOSURE_REQUESTED', 'CLOSED', 'SUSPENDED'];

// Roles inside one shop (FR-70). Exactly one member is SHOP_ADMIN (Shop.primaryAdminId).
// Every member can also have work roles: FRONT_DESK, TECHNICIAN, or both.
const SHOP_ROLES = ['SHOP_ADMIN', 'FRONT_DESK', 'TECHNICIAN'];
const WORK_ROLES = ['FRONT_DESK', 'TECHNICIAN'];

// Platform-level role, separate from shop roles (FR-83 to FR-86).
const PLATFORM_ROLES = ['PLATFORM_OWNER'];

// Repair workflow statuses (FR-25).
const TICKET_STATUSES = [
  'RECEIVED',
  'DIAGNOSING',
  'AWAITING_APPROVAL',
  'AWAITING_PARTS',
  'REPAIRING',
  'QUALITY_CHECK',
  'READY_FOR_PICKUP',
  'COMPLETED',
  'CANCELLED',
  'UNREPAIRABLE',
];

const TICKET_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

const DEVICE_CATEGORIES = ['PHONE', 'TABLET', 'LAPTOP', 'DESKTOP', 'SMARTWATCH', 'CONSOLE', 'TELEVISION', 'AUDIO', 'CAMERA', 'PRINTER', 'OTHER'];

const NOTE_KINDS = ['DIAGNOSIS', 'REPAIR', 'INTERNAL'];

// Tickets in these statuses are finished: they can no longer be edited.
const CLOSED_STATUSES = ['COMPLETED', 'CANCELLED', 'UNREPAIRABLE'];

// A ticket can be cancelled only before repair work starts (FR-15, FR-87).
const CANCELLABLE_STATUSES = ['RECEIVED', 'DIAGNOSING', 'AWAITING_APPROVAL', 'AWAITING_PARTS'];

// Intake photos (FR-11).
const PHOTO_LIMITS = { perUpload: 5, perTicket: 10, maxBytes: 5 * 1024 * 1024 };

// How long a customer's tracking link (QR code) stays valid.
const TRACKING_LINK_DAYS = 180;

module.exports = {
  SHOP_STATUSES,
  SHOP_ROLES,
  WORK_ROLES,
  PLATFORM_ROLES,
  TICKET_STATUSES,
  TICKET_PRIORITIES,
  DEVICE_CATEGORIES,
  NOTE_KINDS,
  CLOSED_STATUSES,
  CANCELLABLE_STATUSES,
  PHOTO_LIMITS,
  TRACKING_LINK_DAYS,
};
