/**
 * Repair work on a ticket (Milestone 4): next step, technician, notes.
 * Which buttons show comes from the server (ticket.actions), so the web app never offers a step
 * the API would refuse.
 */
import { useEffect, useState } from 'react';
import { api, readError } from '../lib/api';
import { NOTE_KIND, STATUS, formatDateTime, formatMinutes, stepInfo } from '../lib/tickets';
import { Alert, Badge, Button, Card, Field, Modal } from './ui';
import { ChoicePills, TextArea } from './TicketBits';

/** "What happens next" for this ticket: one button per step this user may take. */
export function NextStepCard({ ticket, onDone }) {
  const { actions } = ticket;
  const [step, setStep] = useState(null);
  const [returning, setReturning] = useState(false);
  const [error, setError] = useState(null);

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

  let summary = null;
  if (ticket.deviceReturnedAt) {
    summary = `Device returned to the customer on ${formatDateTime(ticket.deviceReturnedAt)}${
      ticket.deviceReturnedBy ? ` by ${ticket.deviceReturnedBy.fullName}` : ''
    }.`;
  } else if (ticket.isClosed) {
    summary = 'The device is still at the shop. Record the return when the customer collects it.';
  } else if (!ticket.assignedTechnician) {
    summary = actions.canAssign
      ? 'Assign a technician to start the repair.'
      : 'Waiting for the front desk to assign a technician.';
  } else if (!actions.transitions.length) {
    summary = `With ${ticket.assignedTechnician.fullName}. Only the assigned technician updates repair progress.`;
  }

  const info = (t) => stepInfo(ticket.status, t.to) || { label: STATUS[t.to]?.label };
  const work = actions.transitions.filter((t) => !info(t).danger);
  const danger = actions.transitions.filter((t) => info(t).danger);
  if (ticket.status === 'QUALITY_CHECK' && actions.transitions.length) {
    summary = 'Test the device, then choose the result. Each choice asks for your test report.';
  }
  if (!summary && !work.length && !danger.length && !actions.canRecordReturn) return null;

  return (
    <Card title="Next step" description={`Now: ${STATUS[ticket.status]?.label}`}>
      <div className="space-y-3">
        <Alert>{error}</Alert>
        {summary && <p className="text-sm text-slate-600">{summary}</p>}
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

function StatusModal({ ticket, step, onClose, onDone }) {
  const info = stepInfo(ticket.status, step.to) || { label: STATUS[step.to]?.label };
  const [testReport, setTestReport] = useState('');
  const [message, setMessage] = useState('');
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
          label="Message for the customer"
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
            disabled={step.testReportRequired && !testReport.trim()}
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
        <p className="font-medium">{ticket.assignedTechnician?.fullName || <span className="text-slate-500">Not assigned yet</span>}</p>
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
