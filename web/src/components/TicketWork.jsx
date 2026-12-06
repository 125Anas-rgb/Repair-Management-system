/**
 * Repair work on a ticket (Milestone 4): next step, technician, notes.
 * Which buttons show comes from the server (ticket.actions), so the web app never offers a step
 * the API would refuse.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, readError } from '../lib/api';
import { APPROVAL_STATUS, NOTE_KIND, STATUS, formatDateTime, formatMinutes, formatRs, stepInfo } from '../lib/tickets';
import { Alert, Badge, Button, Card, Field, Modal } from './ui';
import { ChoicePills, TextArea } from './TicketBits';

/** "What happens next" for this ticket: one button per step this user may take. */
export function NextStepCard({ ticket, onDone }) {
  const { actions } = ticket;
  const [step, setStep] = useState(null);
  const [returning, setReturning] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState(null);

  const accept = async () => {
    setAccepting(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/assignment/respond`, { accept: true, version: ticket.version });
      onDone('You accepted the job.');
    } catch (err) {
      setError(readError(err).message);
      setAccepting(false);
    }
  };

  const recordReturn = async () => {
    if (!window.confirm('Confirm the customer has collected the device?')) return;
    setReturning(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/return`, { version: ticket.version });
      onDone('Device return recorded.');
    } catch (err) {
      setError(readError(err).message);
      setReturning(false);
    }
  };

  const tech = ticket.assignedTechnician?.fullName;
  const request = ticket.approval?.status === 'PENDING' ? ticket.approval : null;
  let summary = null;
  if (actions.canRespondToAssignment) {
    summary = 'This job was assigned to you. Accept it to start, or decline it with a reason so the front desk can give it to someone else.';
  } else if (ticket.deviceReturnedAt) {
    summary = `Device returned to the customer on ${formatDateTime(ticket.deviceReturnedAt)}${
      ticket.deviceReturnedBy ? ` by ${ticket.deviceReturnedBy.fullName}` : ''
    }.`;
  } else if (ticket.isClosed) {
    summary = 'The device is still at the shop. Record the return when the customer collects it.';
  } else if (!ticket.assignedTechnician) {
    const declined = ticket.lastDecline
      ? `${ticket.lastDecline.technician?.fullName} declined this job: "${ticket.lastDecline.reason}". `
      : '';
    summary = actions.canAssign
      ? `${declined}Assign ${declined ? 'another' : 'a'} technician to start the repair.`
      : `${declined}Waiting for the front desk to assign a technician.`;
  } else if (ticket.assignmentStatus === 'PENDING') {
    summary = `Waiting for ${tech} to accept the job.`;
  } else if (ticket.status === 'AWAITING_APPROVAL' && request) {
    summary = 'Waiting for the customer to approve or decline on their tracking page. Only the customer can answer.';
  } else if (ticket.status === 'AWAITING_PARTS' && request) {
    summary = `Waiting for the customer to provide: ${request.title}. When they confirm on their tracking page, the ticket returns to Diagnosing.`;
  } else if (!actions.transitions.length) {
    summary = `With ${tech}. Only the assigned technician updates repair progress.`;
  }

  const info = (t) => stepInfo(ticket.status, t.to) || { label: STATUS[t.to]?.label };
  const work = actions.transitions.filter((t) => !info(t).danger);
  const danger = actions.transitions.filter((t) => info(t).danger);
  if (ticket.status === 'QUALITY_CHECK' && actions.transitions.length) {
    summary = 'Test the device, then choose the result. Each choice asks for your test report.';
  }
  if (!summary && !work.length && !danger.length && !actions.canRecordReturn && !actions.canRespondToAssignment) return null;

  return (
    <Card title="Next step" description={`Now: ${STATUS[ticket.status]?.label}`}>
      <div className="space-y-3">
        <Alert>{error}</Alert>
        {summary && <p className="text-sm text-slate-600">{summary}</p>}
        {actions.canRespondToAssignment && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={accept} busy={accepting}>
              Accept job
            </Button>
            <Button variant="ghost" className="!text-red-700 hover:!bg-red-50" onClick={() => setDeclining(true)}>
              Decline job
            </Button>
          </div>
        )}
        {(work.length > 0 || danger.length > 0 || actions.canRecordReturn) && (
          <div className="flex flex-wrap gap-2">
            {work.map((t, i) => (
              <Button key={t.to} variant={i === 0 ? 'primary' : 'secondary'} onClick={() => setStep(t)}>
                {info(t).label}
              </Button>
            ))}
            {danger.map((t) => (
              <Button key={t.to} variant="ghost" className="!text-red-700 hover:!bg-red-50" onClick={() => setStep(t)}>
                {info(t).label}
              </Button>
            ))}
            {actions.canRecordReturn && (
              <Button onClick={recordReturn} busy={returning}>
                Record device returned
              </Button>
            )}
          </div>
        )}
      </div>
      {declining && <DeclineJobModal ticket={ticket} onClose={() => setDeclining(false)} onDone={onDone} />}
      {step && (
        <StatusModal
          ticket={ticket}
          step={step}
          onClose={() => setStep(null)}
          onDone={(message) => {
            setStep(null);
            onDone(message);
          }}
        />
      )}
    </Card>
  );
}

/** The technician declines an assigned job, with a reason for the front desk. */
function DeclineJobModal({ ticket, onClose, onDone }) {
  const navigate = useNavigate();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/assignment/respond`, { accept: false, reason, version: ticket.version });
      // The ticket is no longer theirs, so go back to their list.
      navigate('/tickets', { state: { notice: `You declined ${ticket.publicRef}. The front desk will assign someone else.` } });
    } catch (err) {
      setError(readError(err).message);
      setBusy(false);
      if (err.response?.status === 409) onDone(null);
    }
  };
  return (
    <Modal open title={`Decline ${ticket.publicRef}?`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Alert>{error}</Alert>
        <p className="text-sm text-slate-600">The front desk sees your reason and gives the job to another technician.</p>
        <TextArea
          label="Reason"
          name="reason"
          placeholder="e.g. No tools for this model, or too much work this week"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" variant="danger" busy={busy} disabled={reason.trim().length < 3}>
            Decline job
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function StatusModal({ ticket, step, onClose, onDone }) {
  const info = stepInfo(ticket.status, step.to) || { label: STATUS[step.to]?.label };
  const [testReport, setTestReport] = useState('');
  const [message, setMessage] = useState('');
  const [approval, setApproval] = useState({ title: '', details: '', estimatedCost: '' });
  const [parts, setParts] = useState({ list: '', details: '' });
  const setP = (e) => setParts((p) => ({ ...p, [e.target.name]: e.target.value }));
  const setA = (e) => setApproval((a) => ({ ...a, [e.target.name]: e.target.value }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/status`, {
        to: step.to,
        message,
        version: ticket.version,
        ...(step.testReportRequired ? { testReport } : {}),
        ...(step.approvalRequired
          ? {
              approval: {
                title: approval.title,
                details: approval.details,
                ...(approval.estimatedCost !== '' ? { estimatedCost: Number(approval.estimatedCost) } : {}),
              },
            }
          : {}),
        ...(step.partsRequired ? { parts } : {}),
      });
      onDone(`${ticket.publicRef} is now ${STATUS[step.to]?.label}.`);
    } catch (err) {
      setError({ ...readError(err), code: err.response?.data?.error?.code });
      setBusy(false);
    }
  };

  return (
    <Modal open title={info.label} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
        <Alert>{error?.message}</Alert>
        {error?.code === 'VERSION_CONFLICT' && (
          <Button variant="secondary" onClick={() => onDone(null)}>
            Reload the latest version
          </Button>
        )}
        <p className="text-sm text-slate-600">
          {STATUS[ticket.status]?.label} → <strong>{STATUS[step.to]?.label}</strong>. {info.hint}
        </p>
        {step.approvalRequired && (
          <div className="space-y-4 rounded-lg border border-slate-200 p-3">
            <Field
              label="What should the customer approve?"
              name="title"
              placeholder="e.g. Replace battery"
              value={approval.title}
              onChange={setA}
              error={error?.fields?.['approval.title']}
            />
            <TextArea
              label="Details"
              name="details"
              optional
              placeholder="e.g. Original battery, 3 months warranty, ready in 2 days"
              value={approval.details}
              onChange={setA}
            />
            <Field
              label="Estimated cost (Rs)"
              name="estimatedCost"
              type="number"
              min="0"
              optional
              value={approval.estimatedCost}
              onChange={setA}
              error={error?.fields?.['approval.estimatedCost']}
            />
            <p className="text-xs text-slate-500">
              The customer sees this on their tracking page and can approve, decline, send a message or call the shop.
            </p>
          </div>
        )}
        {step.partsRequired && (
          <div className="space-y-4 rounded-lg border border-slate-200 p-3">
            <Field
              label="Parts the customer must provide"
              name="list"
              placeholder="e.g. Battery for Galaxy S21"
              value={parts.list}
              onChange={setP}
              error={error?.fields?.['parts.list']}
            />
            <TextArea
              label="Details"
              name="details"
              optional
              placeholder="e.g. Original part only; where to buy it"
              value={parts.details}
              onChange={setP}
            />
            <p className="text-xs text-slate-500">
              The customer sees this list on their tracking page. When they confirm they provided the parts, the ticket goes back to Diagnosing.
            </p>
          </div>
        )}
        {step.testReportRequired && (
          <TextArea
            label="Test report"
            name="testReport"
            placeholder="What you tested and what you found"
            hint="Staff only. Saved with the ticket."
            value={testReport}
            onChange={(e) => setTestReport(e.target.value)}
            error={error?.fields?.testReport}
          />
        )}
        <TextArea
          label={step.approvalRequired || step.partsRequired ? 'Extra message for the customer' : 'Message for the customer'}
          name="message"
          optional={!step.reasonRequired}
          hint="Shown on the customer's tracking page. Do not write staff-only details here; use a note instead."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          error={error?.fields?.message}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            type="submit"
            variant={info.danger ? 'danger' : 'primary'}
            busy={busy}
            disabled={
              (step.testReportRequired && !testReport.trim()) ||
              (step.approvalRequired && approval.title.trim().length < 3) ||
              (step.partsRequired && parts.list.trim().length < 2)
            }
          >
            {info.label}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Who repairs this device, with every past assignment (FR-30). */
export function TechnicianCard({ ticket, onDone }) {
  const { actions } = ticket;
  const [technicians, setTechnicians] = useState(null);
  const [choice, setChoice] = useState(ticket.assignedTechnician?.id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!actions.canAssign) return undefined;
    let alive = true;
    api
      .get('/tickets/technicians')
      .then(({ data }) => alive && setTechnicians(data.items))
      .catch((err) => alive && setError(readError(err).message));
    return () => {
      alive = false;
    };
  }, [actions.canAssign]);

  const current = ticket.assignedTechnician?.id || '';
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/assign`, { technicianId: choice || null, version: ticket.version });
      const name = technicians?.find((t) => t.id === choice)?.fullName;
      onDone(choice ? `Assigned to ${name}.` : 'Technician removed.');
    } catch (err) {
      setError(readError(err).message);
      setBusy(false);
    }
  };

  const past = ticket.assignments.filter((a) => a.unassignedAt);
  return (
    <Card title="Technician">
      <div className="space-y-4">
        <Alert>{error}</Alert>
        <p className="font-medium">
          {ticket.assignedTechnician?.fullName || <span className="text-slate-500">Not assigned yet</span>}
          {ticket.assignmentStatus === 'PENDING' && (
            <span className="ml-2">
              <Badge tone="amber">Not accepted yet</Badge>
            </span>
          )}
        </p>
        {actions.canAssign && (
          <div className="space-y-2">
            <select
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              aria-label="Choose a technician"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            >
              <option value="" disabled={Boolean(current) && !actions.canUnassign}>
                {technicians ? 'No technician' : 'Loading…'}
              </option>
              {technicians?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} ({t.openTickets} open)
                </option>
              ))}
            </select>
            <Button onClick={save} busy={busy} disabled={choice === current} className="w-full">
              {current ? 'Change technician' : 'Assign'}
            </Button>
          </div>
        )}
        {technicians && technicians.length === 0 && (
          <p className="text-xs text-slate-500">Nobody in this shop works as a technician yet. The shop admin can set this on the Staff page.</p>
        )}
        {past.length > 0 && (
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Earlier</p>
            <ul className="mt-1 space-y-1 text-xs text-slate-600">
              {past.map((a) => (
                <li key={a.id}>
                  {a.technician?.fullName}: {formatDateTime(a.assignedAt)} to {formatDateTime(a.unassignedAt)}
                  {a.status === 'DECLINED' && <span className="text-red-700"> · declined: {a.declineReason}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

/** Staff-only notes: diagnosis, repair work, internal messages (FR-31 to FR-33). Never shown to the customer. */
export function NotesCard({ ticket, onDone }) {
  const kinds = ticket.actions.canWriteWorkNotes ? ['DIAGNOSIS', 'REPAIR', 'INTERNAL'] : ['INTERNAL'];
  const canAdd = ticket.actions.canAddNotes;
  const [kind, setKind] = useState(kinds[0]);
  const [body, setBody] = useState('');
  const [minutes, setMinutes] = useState('');
  const [parts, setParts] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const isWork = kind !== 'INTERNAL';

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/notes`, {
        kind,
        body,
        ...(isWork && minutes !== '' ? { timeSpentMinutes: Number(minutes) } : {}),
        ...(isWork ? { partsRequired: parts } : {}),
      });
      setBody('');
      setMinutes('');
      setParts('');
      setBusy(false);
      onDone('Note added.');
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };

  return (
    <Card title="Notes" description="Staff only. The customer never sees notes.">
      {!canAdd && !ticket.notes.length && <p className="text-sm text-slate-500">No notes yet.</p>}
      {canAdd && (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Alert>{error?.fields ? null : error?.message}</Alert>
          {kinds.length > 1 && (
            <ChoicePills
              label="Kind of note"
              value={kind}
              onChange={setKind}
              options={kinds.map((k) => ({ value: k, label: NOTE_KIND[k].label }))}
            />
          )}
          <TextArea
            label={kinds.length > 1 ? 'Note' : 'Internal note'}
            name="body"
            placeholder={NOTE_KIND[kind].hint}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            error={error?.fields?.body}
          />
          {isWork && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Time spent (minutes)"
                name="timeSpentMinutes"
                type="number"
                min="0"
                max="1440"
                optional
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                error={error?.fields?.timeSpentMinutes}
              />
              <Field
                label="Parts required"
                name="partsRequired"
                optional
                placeholder="e.g. Display flex cable"
                value={parts}
                onChange={(e) => setParts(e.target.value)}
                error={error?.fields?.partsRequired}
              />
            </div>
          )}
          <div className="flex justify-end">
            <Button type="submit" busy={busy} disabled={!body.trim()}>
              Add note
            </Button>
          </div>
        </form>
      )}

      {ticket.notes.length > 0 && (
        <ul className={`divide-y divide-slate-100 ${canAdd ? 'mt-6 border-t border-slate-100' : ''}`}>
          {ticket.notes.map((n) => (
            <li key={n.id} className="py-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Badge tone={NOTE_KIND[n.kind]?.tone}>{NOTE_KIND[n.kind]?.label}</Badge>
                <span className="font-medium text-slate-700">{n.author?.fullName}</span>
                <span>{formatDateTime(n.createdAt)}</span>
              </div>
              <p className="mt-2 whitespace-pre-line text-sm">{n.body}</p>
              {(n.timeSpentMinutes != null || n.partsRequired) && (
                <p className="mt-1 text-xs text-slate-500">
                  {n.timeSpentMinutes != null && <>Time: {formatMinutes(n.timeSpentMinutes)}</>}
                  {n.timeSpentMinutes != null && n.partsRequired && ' · '}
                  {n.partsRequired && <>Parts: {n.partsRequired}</>}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Saved test reports, newest first (FR-48). Staff only. */
export function QualityChecksCard({ ticket }) {
  if (!ticket.qualityChecks.length) return null;
  return (
    <Card title="Test reports" description="Written at quality check. Staff only.">
      <ul className="divide-y divide-slate-100">
        {ticket.qualityChecks.map((q) => (
          <li key={q.id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Badge tone={q.result === 'PASSED' ? 'green' : 'red'}>{q.result === 'PASSED' ? 'Passed' : 'Failed'}</Badge>
              <span>then {STATUS[q.nextStatus]?.label}</span>
              <span>·</span>
              <span className="font-medium text-slate-700">{q.testedBy?.fullName}</span>
              <span>{formatDateTime(q.createdAt)}</span>
            </div>
            <p className="mt-2 whitespace-pre-line text-sm">{q.report}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * What the customer was asked to approve, their answer, and the conversation (FR-26, FR-29).
 * Front desk and the assigned technician can reply while the request is open.
 */
export function ApprovalCard({ ticket, onDone }) {
  const a = ticket.approval;
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!a) return null;

  const open = a.status === 'PENDING';
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/approval/messages`, { body });
      setBody('');
      setBusy(false);
      onDone('Reply sent to the customer.');
    } catch (err) {
      setError(readError(err).message);
      setBusy(false);
    }
  };

  const parts = a.kind === 'PARTS';
  let outcome = null;
  if (['APPROVED', 'DECLINED', 'PROVIDED'].includes(a.status)) {
    const verb = { APPROVED: 'Approved', DECLINED: 'Declined', PROVIDED: 'Parts provided' }[a.status];
    const who = a.decidedBy === 'CUSTOMER' ? 'the customer on the tracking page' : a.decider?.fullName || 'staff';
    outcome = `${verb} by ${who}, ${formatDateTime(a.decidedAt)}.${a.decisionNote ? ` "${a.decisionNote}"` : ''}`;
  }

  return (
    <Card
      title={parts ? 'Parts from the customer' : 'Customer approval'}
      description={`Asked by ${a.requestedBy?.fullName}, ${formatDateTime(a.createdAt)}`}
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{parts ? `Parts: ${a.title}` : a.title}</p>
            <Badge tone={APPROVAL_STATUS[a.status]?.tone}>{APPROVAL_STATUS[a.status]?.label}</Badge>
          </div>
          {a.estimatedCost != null && <p className="mt-1 text-sm font-medium">{formatRs(a.estimatedCost)}</p>}
          {a.details && <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{a.details}</p>}
          {outcome && <p className="mt-2 text-sm text-slate-700">{outcome}</p>}
        </div>

        {a.messages.length > 0 && (
          <ul className="space-y-2">
            {a.messages.map((m) => (
              <li key={m.id} className={`flex ${m.sender === 'STAFF' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${m.sender === 'STAFF' ? 'bg-brand-50' : 'bg-slate-100'}`}>
                  <p className="text-xs font-medium text-slate-500">{m.sender === 'STAFF' ? m.staff?.fullName || 'Shop' : 'Customer'}</p>
                  <p className="whitespace-pre-line">{m.body}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{formatDateTime(m.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {open && ticket.actions.canMessageCustomer && (
          <form onSubmit={send} className="flex gap-2">
            <input
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Reply to the customer"
              aria-label="Reply to the customer"
              maxLength={1000}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
            <Button type="submit" busy={busy} disabled={!body.trim()}>
              Send
            </Button>
          </form>
        )}
        <Alert>{error}</Alert>
        {open && (
          <p className="text-xs text-slate-500">
            {parts
              ? 'Only the customer confirms the parts, on their tracking page. If they cannot provide them, cancel the ticket.'
              : 'Only the customer can approve or decline, on their tracking page. If they phone, ask them to use the page (or cancel the ticket if they say no).'}
          </p>
        )}
        {ticket.earlierApprovals.length > 0 && (
          <p className="text-xs text-slate-500">
            Earlier requests: {ticket.earlierApprovals.map((e) => `${e.title} (${APPROVAL_STATUS[e.status]?.label})`).join(', ')}
          </p>
        )}
      </div>
    </Card>
  );
}
