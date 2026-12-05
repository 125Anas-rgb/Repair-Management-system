/**
 * Repair workflow rules (FR-25 to FR-28, FR-87 to FR-89).
 * Plain functions with no database access, so the API and the tests use exactly the same rules.
 */
const { CLOSED_STATUSES, CANCELLABLE_STATUSES } = require('../../config/constants');

/**
 * Which status can follow which. Cancelling has its own action (needs a reason, FR-87),
 * so CANCELLED is not listed here. Shops cannot change these yet (FR-28 "shop-configured"
 * comes with shop settings in the second half); these are the defaults every shop starts with.
 */
const TRANSITIONS = {
  RECEIVED: ['DIAGNOSING'],
  DIAGNOSING: ['AWAITING_APPROVAL', 'AWAITING_PARTS', 'REPAIRING', 'UNREPAIRABLE'],
  AWAITING_APPROVAL: ['REPAIRING', 'AWAITING_PARTS'],
  AWAITING_PARTS: ['REPAIRING', 'UNREPAIRABLE'],
  REPAIRING: ['QUALITY_CHECK', 'READY_FOR_PICKUP', 'AWAITING_PARTS', 'UNREPAIRABLE'],
  // After testing: passed → Ready for pickup; failed → back to Repairing or Diagnosing, or Unrepairable.
  QUALITY_CHECK: ['READY_FOR_PICKUP', 'REPAIRING', 'DIAGNOSING', 'UNREPAIRABLE'],
  READY_FOR_PICKUP: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  UNREPAIRABLE: [],
};

// Moving to these needs a message the customer will see (FR-88: why it cannot be repaired).
const REASON_REQUIRED = ['UNREPAIRABLE'];

// Leaving Quality check needs a test report (FR-48).
const TEST_REPORT_FROM = ['QUALITY_CHECK'];

// Tickets that can be handed back after the "Device returned" step (FR-89). COMPLETED records it by itself.
const RETURNABLE_STATUSES = ['CANCELLED', 'UNREPAIRABLE'];

/*
 * Who does what (FR-70, as agreed for this project):
 * - Front desk: customers, booking, editing, photos, QR, assigning technicians, recording the
 *   customer's approval, handing devices back, cancelling on the customer's request.
 * - Technician: the repair steps and diagnosis/repair notes on tickets assigned to them.
 * - Shop admin: staff and shop details. Sees every ticket (read-only) and can close a ticket that
 *   has a problem (adminClose). Anything else only if the admin also works front desk or technician.
 */
const isAdmin = (ctx) => ctx.roles.includes('SHOP_ADMIN');
const isFrontDesk = (ctx) => ctx.roles.includes('FRONT_DESK');
const isAssignedTech = (ctx, ticket) => ctx.roles.includes('TECHNICIAN') && ticket.assignedTechnicianId === ctx.id;

/**
 * May this user move this ticket to `to`? Returns null when allowed, or the reason it is not.
 * - Handing the device over (Ready for pickup → Completed) is front desk work.
 * - The customer's answer to an estimate (from Awaiting approval) can be recorded by front desk
 *   or the assigned technician.
 * - Every other step is repair work for the assigned technician (FR-31, FR-88).
 * - Repair work needs a technician assigned first.
 */
function transitionBlocker(ctx, ticket, to) {
  const allowed = TRANSITIONS[ticket.status] || [];
  if (!allowed.includes(to)) return `A ticket that is ${ticket.status} cannot move to ${to}.`;

  if (to === 'COMPLETED') {
    return isFrontDesk(ctx) ? null : 'Only the front desk can hand a device back to the customer.';
  }
  if (!ticket.assignedTechnicianId) return 'Assign a technician before starting repair work.';
  if (ticket.status === 'AWAITING_APPROVAL' && isFrontDesk(ctx)) return null;
  if (isAssignedTech(ctx, ticket)) return null;
  return 'Only the assigned technician can update repair progress.';
}

/** What this user can do with this ticket now; the web and mobile apps show buttons from it. */
function allowedActions(ctx, ticket) {
  const closed = CLOSED_STATUSES.includes(ticket.status);
  const transitions = (TRANSITIONS[ticket.status] || [])
    .filter((to) => !transitionBlocker(ctx, ticket, to))
    .map((to) => ({
      to,
      reasonRequired: REASON_REQUIRED.includes(to),
      testReportRequired: TEST_REPORT_FROM.includes(ticket.status),
    }));
  const desk = isFrontDesk(ctx);
  return {
    transitions,
    canEdit: desk && !closed,
    canCancel: desk && CANCELLABLE_STATUSES.includes(ticket.status),
    canAssign: desk && !closed,
    canUnassign: desk && ticket.status === 'RECEIVED' && Boolean(ticket.assignedTechnicianId),
    canRecordReturn: desk && RETURNABLE_STATUSES.includes(ticket.status) && !ticket.deviceReturnedAt,
    canAddNotes: desk || isAssignedTech(ctx, ticket),
    canWriteWorkNotes: isAssignedTech(ctx, ticket),
    canManagePhotos: desk,
    canManageTracking: desk,
    // The admin's one ticket action: close a ticket that has a problem (ends as Cancelled).
    canAdminClose: isAdmin(ctx) && !closed,
  };
}

module.exports = {
  TRANSITIONS,
  REASON_REQUIRED,
  RETURNABLE_STATUSES,
  TEST_REPORT_FROM,
  transitionBlocker,
  allowedActions,
  isFrontDesk,
  isAdmin,
  isAssignedTech,
};
