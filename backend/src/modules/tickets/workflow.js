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
  // Only the customer answers an approval request (tracking page): approved → Repairing,
  // declined → Cancelled. Staff cannot move the ticket on for them.
  AWAITING_APPROVAL: [],
  // The customer confirms on the tracking page that they provided the parts → Diagnosing.
  AWAITING_PARTS: ['UNREPAIRABLE'],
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

// Steps that ask the customer for something, with what the technician must fill in.
const CUSTOMER_REQUEST_STEPS = { AWAITING_APPROVAL: 'APPROVAL', AWAITING_PARTS: 'PARTS' };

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
 * `ticket.assignmentStatus` is the current technician's answer: PENDING, ACCEPTED (or null if none).
 * - Handing the device over (Ready for pickup → Completed) is front desk work.
 * - Every other step is repair work for the assigned technician, after accepting the job (FR-31, FR-88).
 */
function transitionBlocker(ctx, ticket, to) {
  const allowed = TRANSITIONS[ticket.status] || [];
  if (!allowed.includes(to)) return `A ticket that is ${ticket.status} cannot move to ${to}.`;

  if (to === 'COMPLETED') {
    return isFrontDesk(ctx) ? null : 'Only the front desk can hand a device back to the customer.';
  }
  if (!ticket.assignedTechnicianId) return 'Assign a technician before starting repair work.';
  if (!isAssignedTech(ctx, ticket)) return 'Only the assigned technician can update repair progress.';
  if (ticket.assignmentStatus === 'PENDING') return 'Only the assigned technician can work on it after accepting the job.';
  return null;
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
      approvalRequired: to === 'AWAITING_APPROVAL',
      partsRequired: to === 'AWAITING_PARTS',
    }));
  const desk = isFrontDesk(ctx);
  return {
    transitions,
    // Intake details can be corrected only until the technician starts work (diagnosis).
    canEdit: desk && ticket.status === 'RECEIVED',
    canCancel: desk && CANCELLABLE_STATUSES.includes(ticket.status),
    canAssign: desk && !closed,
    canUnassign: desk && ticket.status === 'RECEIVED' && Boolean(ticket.assignedTechnicianId),
    canRecordReturn: desk && RETURNABLE_STATUSES.includes(ticket.status) && !ticket.deviceReturnedAt,
    canAddNotes: desk || isAssignedTech(ctx, ticket),
    canWriteWorkNotes: isAssignedTech(ctx, ticket),
    canManagePhotos: desk,
    // The assigned technician has not yet accepted or declined the job.
    canRespondToAssignment: isAssignedTech(ctx, ticket) && ticket.assignmentStatus === 'PENDING',
    // Reply in the customer's approval conversation.
    canMessageCustomer: desk || isAssignedTech(ctx, ticket),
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
  CUSTOMER_REQUEST_STEPS,
  transitionBlocker,
  allowedActions,
  isFrontDesk,
  isAdmin,
  isAssignedTech,
};
