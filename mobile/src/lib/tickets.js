// Labels and colours for ticket statuses, priorities and device types.

export const STATUS = {
  RECEIVED: { label: 'Received', tone: 'slate' },
  DIAGNOSING: { label: 'Diagnosing', tone: 'amber' },
  AWAITING_APPROVAL: { label: 'Awaiting approval', tone: 'amber' },
  AWAITING_PARTS: { label: 'Awaiting parts', tone: 'amber' },
  REPAIRING: { label: 'Repairing', tone: 'teal' },
  QUALITY_CHECK: { label: 'Quality check', tone: 'teal' },
  READY_FOR_PICKUP: { label: 'Ready for pickup', tone: 'green' },
  COMPLETED: { label: 'Completed', tone: 'green' },
  CANCELLED: { label: 'Cancelled', tone: 'red' },
  UNREPAIRABLE: { label: 'Unrepairable', tone: 'red' },
};

export const PRIORITY = {
  LOW: { label: 'Low', tone: 'slate' },
  NORMAL: { label: 'Normal', tone: 'slate' },
  HIGH: { label: 'High', tone: 'amber' },
  URGENT: { label: 'Urgent', tone: 'red' },
};

export const DEVICE = {
  PHONE: 'Phone',
  TABLET: 'Tablet',
  LAPTOP: 'Laptop',
  DESKTOP: 'Desktop',
  SMARTWATCH: 'Smartwatch',
  CONSOLE: 'Game console',
  TELEVISION: 'Television',
  AUDIO: 'Audio device',
  CAMERA: 'Camera',
  PRINTER: 'Printer',
  OTHER: 'Other',
};

export const STATUS_FILTERS = [
  { value: 'OPEN', label: 'Open tickets' },
  { value: '', label: 'All tickets' },
  { value: 'CLOSED', label: 'Closed tickets' },
  ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })),
];

export const formatDateTime = (value) =>
  value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';

export const formatDate = (value) => (value ? new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '');

/**
 * Button text for each next step, and what it tells the person pressing it.
 * The server decides which steps a user may take (ticket.actions.transitions).
 */
export const STEP = {
  DIAGNOSING: { label: 'Start diagnosis', hint: '\nCheck what is wrong with the device.' },
  AWAITING_APPROVAL: {
    label: 'Ask customer to approve',
    hint: '\nClarify exactly what the customer has to approve.',
  },
  AWAITING_PARTS: {
    label: 'Ask customer for parts',
    hint: '\nList the parts the customer must provide.\nAfter providing parts, the ticket returns to Diagnosing.',
  },
  REPAIRING: { label: 'Start repair', hint: '\nMake sure that the customer has agreed to the repair.' },
  QUALITY_CHECK: { label: 'Send to quality check', hint: 'The repair is done and is being tested.' },
  READY_FOR_PICKUP: { label: 'Ready for pickup', hint: 'The customer can come and collect the device.' },
  COMPLETED: {
    label: 'Hand over to customer',
    hint: 'The customer has collected the device. This closes the ticket and records the return.',
  },
  UNREPAIRABLE: {
    label: 'Mark unrepairable',
    hint: 'Explain why the device cannot be repaired.',
    danger: true,
  },
};

// After quality check the same steps mean something different, so the buttons say so.
export const STEP_AFTER_TEST = {
  READY_FOR_PICKUP: { label: 'Passed: ready for pickup', hint: '\nThe device passed testing. The customer can collect it.' },
  REPAIRING: { label: 'Failed: back to repair', hint: '\nTesting found a problem the technician can fix.' },
  DIAGNOSING: { label: 'Failed: diagnose again', hint: '\nTesting found a new or different problem that needs checking.' },
  UNREPAIRABLE: {
    label: 'Mark unrepairable',
    hint: '\nTesting shows the device cannot be fixed. Explain why.',
    danger: true,
  },
};

export const stepInfo = (from, to) => (from === 'QUALITY_CHECK' && STEP_AFTER_TEST[to]) || STEP[to];

export const APPROVAL_STATUS = {
  PENDING: { label: 'Waiting for the customer', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'green' },
  DECLINED: { label: 'Declined', tone: 'red' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'slate' },
  PROVIDED: { label: 'Provided', tone: 'green' },
};

/** 6500 → "Rs 6,500" */
export const formatRs = (n) => (n == null ? '' : `Rs ${Number(n).toLocaleString('en-PK')}`);

export const NOTE_KIND = {
  DIAGNOSIS: { label: 'Diagnosis', tone: 'amber', hint: 'What is wrong and what work is needed' },
  REPAIR: { label: 'Repair', tone: 'teal', hint: 'What was done' },
  INTERNAL: { label: 'Internal', tone: 'slate', hint: 'Staff-only message' },
};

/** Minutes as "1 h 30 min". */
export const formatMinutes = (m) => {
  if (m == null) return '';
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return [h ? `${h} h` : '', rest || !h ? `${rest} min` : ''].filter(Boolean).join(' ');
};
