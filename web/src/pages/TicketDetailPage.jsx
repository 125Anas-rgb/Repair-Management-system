import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { hasRole } from '../lib/labels';
import { formatPhone } from '../lib/phone';
import { DEVICE, PRIORITY, STATUS, formatDate, formatDateTime } from '../lib/tickets';
import { Alert, Button, Card, Field, Modal } from '../components/ui';
import { AuthImage, ChoicePills, PriorityBadge, StatusBadge, TextArea } from '../components/TicketBits';
import { ApprovalCard, NextStepCard, NotesCard, QualityChecksCard, TechnicianCard } from '../components/TicketWork';

/**
 * One ticket: intake details, photos, repair progress, technician, notes and history
 * (FR-13 to FR-15, FR-25 to FR-33). The buttons shown come from ticket.actions, worked out by the server.
 */
export default function TicketDetailPage() {
  const { id } = useParams();
  const { roles } = useAuth();
  const canManage = hasRole(roles, 'FRONT_DESK');
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState(null); // 'edit' | 'cancel' | 'adminClose'
  const [viewing, setViewing] = useState(null); // photo being shown large
  const { setTitle } = useOutletContext() || {};
  const version = useRef(null);

  const load = useCallback(
    () =>
      api
        .get(`/tickets/${id}`)
        .then(({ data }) => {
          // Something changed since the last load (e.g. the customer approved): the old green message is out of date.
          if (version.current !== null && data.version !== version.current) setNotice(null);
          version.current = data.version;
          setTicket(data);
          setTitle?.(data.publicRef); // the orange bar shows the reference, as on the phone
          setError(null);
        })
        .catch((err) => setError(readError(err).message)),
    [id],
  );

  useEffect(() => {
    version.current = null;
    load();
  }, [load]);

  // A green message disappears by itself after a few seconds.
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  // While the customer is being asked something, check every 20 seconds for their answer (same as the mobile app).
  const waiting = ticket?.approval?.status === 'PENDING';
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [waiting, load]);

  const done = (message) => {
    setModal(null);
    // Reload first, then show the message for this change (reloading clears older messages).
    load().then(() => {
      if (message) setNotice(message);
    });
  };

  if (error && !ticket) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Alert>{error}</Alert>
        <Link to="/tickets" className="text-sm font-medium text-brand-700 hover:underline">
          ← Back to tickets
        </Link>
      </div>
    );
  }
  if (!ticket) return <p className="text-sm text-slate-500">Loading ticket…</p>;

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/tickets" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
        <span aria-hidden="true">←</span> Tickets
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-bold">{ticket.publicRef}</h1>
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {ticket.brand} {ticket.model} · booked {formatDateTime(ticket.createdAt)} by {ticket.createdBy?.fullName}
          </p>
        </div>
        {(canManage || ticket.actions.canAdminClose) && (
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <Link to={`/tickets/${ticket.id}/receipt`} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Receipt &amp; QR
              </Link>
            )}
            {ticket.actions.canEdit && (
              <Button variant="secondary" onClick={() => setModal('edit')}>
                Edit
              </Button>
            )}
            {ticket.actions.canCancel && (
              <Button variant="danger" onClick={() => setModal('cancel')}>
                Cancel ticket
              </Button>
            )}
            {ticket.actions.canAdminClose && !ticket.actions.canCancel && (
              <Button variant="danger" onClick={() => setModal('adminClose')}>
                Close ticket
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mb-4 space-y-3">
        <Alert kind="success">{notice}</Alert>
        {ticket.status === 'CANCELLED' && <Alert kind="info">Cancelled: {ticket.cancelReason}</Alert>}
        {ticket.status === 'UNREPAIRABLE' && (
          <Alert kind="info">Unrepairable: {ticket.statusHistory.at(-1)?.reason}</Alert>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <NextStepCard ticket={ticket} onDone={done} />

          <ApprovalCard ticket={ticket} onDone={done} />

          <Card title="Device and problem">
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <Item label="Device" value={`${DEVICE[ticket.deviceCategory]}: ${ticket.brand} ${ticket.model}`} />
              <Item label="Serial / IMEI" value={ticket.serialImei} mono />
              <Item label="Problem reported" value={ticket.reportedIssue} />
              <Item label="Condition at intake" value={ticket.intakeCondition || 'Not noted'} />
              <Item label="Accessories" value={ticket.accessories || 'None'} />
              <Item label="Priority" value={PRIORITY[ticket.priority]?.label} />
              <Item label="Technician" value={ticket.assignedTechnician?.fullName || 'Not assigned yet'} />
              <Item label="Last updated" value={formatDateTime(ticket.updatedAt)} />
            </dl>
          </Card>

          <Card title="Photos" description={ticket.photos.length ? `${ticket.photos.length} photo${ticket.photos.length > 1 ? 's' : ''} taken at intake.` : 'No photos yet.'}>
            <div className="flex flex-wrap gap-3">
              {ticket.photos.map((p) => (
                <div key={p.id} className="group relative">
                  <button type="button" onClick={() => setViewing(p)} className="block overflow-hidden rounded-lg border border-slate-200">
                    <AuthImage src={`/tickets/${ticket.id}/photos/${p.id}`} alt={p.originalName || 'Ticket photo'} className="h-28 w-28" />
                  </button>
                  {canManage && !ticket.isClosed && <DeletePhoto ticketId={ticket.id} photo={p} onDone={done} />}
                </div>
              ))}
              {canManage && !ticket.isClosed && ticket.photos.length < 10 && <AddPhotos ticketId={ticket.id} onDone={done} />}
            </div>
          </Card>

          <QualityChecksCard ticket={ticket} />

          <NotesCard ticket={ticket} onDone={done} />
        </div>

        <div className="space-y-6">
          <Card title="Customer">
            <p className="font-medium">{ticket.customer.fullName}</p>
            <p className="text-sm text-slate-600">{formatPhone(ticket.customer.phone)}</p>
            {ticket.customer.email && <p className="text-sm text-slate-600">{ticket.customer.email}</p>}
          </Card>

          <TechnicianCard key={`${ticket.id}-${ticket.version}`} ticket={ticket} onDone={done} />

          <TrackingCard ticket={ticket} canManage={canManage} />

          <Card title="Ticket history">
            <ol className="relative space-y-5 border-l border-slate-200 pl-5">
              {ticket.statusHistory.map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[1.62rem] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-600" />
                  <p className="text-sm font-medium">{STATUS[h.toStatus]?.label}</p>
                  {h.reason && <p className="text-sm text-slate-600">{h.reason}</p>}
                  <p className="text-xs text-slate-500">
                    {formatDateTime(h.createdAt)} · {h.actor?.fullName || 'Customer (tracking page)'}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {modal === 'edit' && <EditModal ticket={ticket} onClose={() => setModal(null)} onDone={done} onReload={load} />}
      {modal === 'cancel' && <CancelModal ticket={ticket} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'adminClose' && <CancelModal ticket={ticket} asAdmin onClose={() => setModal(null)} onDone={done} />}
      {viewing && (
        <Modal open title={viewing.originalName || 'Photo'} onClose={() => setViewing(null)}>
          <AuthImage src={`/tickets/${ticket.id}/photos/${viewing.id}`} alt={viewing.originalName || 'Ticket photo'} className="max-h-[70vh] w-full !object-contain" />
          <p className="mt-2 text-xs text-slate-500">
            Added {formatDateTime(viewing.createdAt)} by {viewing.uploadedBy?.fullName}
          </p>
        </Modal>
      )}
    </div>
  );
}

/** The customer's QR tracking code, the same one printed on the receipt. */
function TrackingCard({ ticket, canManage }) {
  const [tracking, setTracking] = useState(undefined); // undefined = loading, null = none
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .get(`/tickets/${ticket.id}/tracking-link`)
      .then(({ data }) => alive && setTracking(data.tracking))
      .catch((err) => alive && setError(readError(err).message));
    return () => {
      alive = false;
    };
  }, [ticket.id]);

  return (
    <Card title="Customer tracking">
      <Alert>{error}</Alert>
      {tracking === undefined && !error && <p className="text-sm text-slate-500">Loading QR code…</p>}
      {tracking && (
        <div className="flex items-center gap-4">
          <img src={tracking.qrDataUrl} alt="QR code for the customer's tracking page" className="h-28 w-28 rounded border border-slate-200" />
          <div className="text-sm">
            <p className="text-slate-600">The customer scans this to follow the repair. No account needed.</p>
            <p className="mt-1 text-xs text-slate-500">Valid until {formatDate(tracking.expiresAt)}</p>
            <Link to={`/tickets/${ticket.id}/receipt`} className="mt-2 inline-block font-medium text-brand-700 hover:underline">
              Print receipt
            </Link>
          </div>
        </div>
      )}
      {tracking === null && (
        <div className="text-sm text-slate-600">
          <p>No active QR code for this ticket.</p>
          {canManage && !ticket.isClosed && (
            <Link to={`/tickets/${ticket.id}/receipt`} className="mt-2 inline-block font-medium text-brand-700 hover:underline">
              Create one on the receipt page
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}

function Item({ label, value, wide, mono }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="text-slate-500">{label}</dt>
      <dd className={`mt-0.5 whitespace-pre-line ${mono ? 'font-mono' : ''}`}>{value || '—'}</dd>
    </div>
  );
}

function AddPhotos({ ticketId, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const onPick = async (e) => {
    const files = [...e.target.files].slice(0, 5);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      files.forEach((f) => body.append('photos', f));
      const { data } = await api.post(`/tickets/${ticketId}/photos`, body);
      onDone(`${data.added} photo${data.added > 1 ? 's' : ''} added.`);
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="flex h-28 w-28 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-sm text-slate-500 hover:bg-slate-50">
        <span className="text-2xl leading-none">+</span>
        {busy ? 'Uploading…' : 'Add photos'}
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={onPick} disabled={busy} className="sr-only" />
      </label>
      {error && <p className="mt-1 max-w-48 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function DeletePhoto({ ticketId, photo, onDone }) {
  const remove = async () => {
    if (!window.confirm('Remove this photo?')) return;
    try {
      await api.delete(`/tickets/${ticketId}/photos/${photo.id}`);
      onDone('Photo removed.');
    } catch (err) {
      window.alert(readError(err).message);
    }
  };
  return (
    <button
      type="button"
      onClick={remove}
      className="absolute right-1 top-1 hidden rounded-full bg-white/90 px-2 text-xs font-semibold text-slate-700 shadow group-hover:block"
      aria-label="Remove photo"
    >
      ✕
    </button>
  );
}

/** Edit intake details. Sends the version it loaded; a 409 means someone else saved first. */
function EditModal({ ticket, onClose, onDone, onReload }) {
  const [form, setForm] = useState({
    category: ticket.deviceCategory,
    brand: ticket.brand,
    model: ticket.model,
    serialImei: ticket.serialImei || '',
    reportedIssue: ticket.reportedIssue,
    intakeCondition: ticket.intakeCondition || '',
    accessories: ticket.accessories || '',
    priority: ticket.priority,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/tickets/${ticket.id}`, {
        version: ticket.version,
        device: { category: form.category, brand: form.brand, model: form.model, serialImei: form.serialImei },
        reportedIssue: form.reportedIssue,
        intakeCondition: form.intakeCondition,
        accessories: form.accessories,
        priority: form.priority,
      });
      onDone('Ticket updated.');
    } catch (err) {
      setError({ ...readError(err), code: err.response?.data?.error?.code });
      setBusy(false);
    }
  };

  return (
    <Modal open title={`Edit ${ticket.publicRef}`} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
        <Alert>{error?.message}</Alert>
        {error?.code === 'VERSION_CONFLICT' && (
          <Button
            variant="secondary"
            onClick={() => {
              onClose();
              onReload();
            }}
          >
            Reload the latest version
          </Button>
        )}
        <ChoicePills
          label="Device type"
          value={form.category}
          onChange={(v) => setForm((f) => ({ ...f, category: v }))}
          options={Object.entries(DEVICE).map(([value, label]) => ({ value, label }))}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Brand" name="brand" value={form.brand} onChange={set('brand')} error={error?.fields?.['device.brand']} />
          <Field label="Model" name="model" value={form.model} onChange={set('model')} error={error?.fields?.['device.model']} />
        </div>
        <Field label="Serial number / IMEI" name="serialImei" optional value={form.serialImei} onChange={set('serialImei')} />
        <TextArea label="Problem reported" name="reportedIssue" value={form.reportedIssue} onChange={set('reportedIssue')} error={error?.fields?.reportedIssue} />
        <TextArea label="Condition at intake" name="intakeCondition" optional value={form.intakeCondition} onChange={set('intakeCondition')} />
        <Field label="Accessories" name="accessories" optional value={form.accessories} onChange={set('accessories')} />
        <ChoicePills
          label="Priority"
          value={form.priority}
          onChange={(v) => setForm((f) => ({ ...f, priority: v }))}
          options={Object.entries(PRIORITY).map(([value, p]) => ({ value, label: p.label }))}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" busy={busy}>
            Save changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Cancel a ticket. Front desk cancels on the customer's request before repair starts; the shop admin
 * can close any open ticket that has a problem (asAdmin). Both end as Cancelled with a reason.
 */
function CancelModal({ ticket, asAdmin = false, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/${asAdmin ? 'admin-close' : 'cancel'}`, { reason, version: ticket.version });
      onDone(`${ticket.publicRef} was ${asAdmin ? 'closed' : 'cancelled'}.`);
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };

  return (
    <Modal open title={`${asAdmin ? 'Close' : 'Cancel'} ${ticket.publicRef}?`} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Alert>{error?.message}</Alert>
        <p className="whitespace-pre-line text-sm text-slate-600">
          {asAdmin
            ? 'Use this only when a ticket has a problem that cannot be solved in the normal way (a complaint, a mistake, a ticket stuck too long). It is closed as Cancelled from any stage. The customer sees your reason on their tracking page; front desk then returns the device.'
            : 'When the customer no longer wants the repair.\nRemember to return the device.'}
        </p>
        <TextArea
          label="Reason"
          name="reason"
          placeholder={asAdmin ? 'e.g. Closed after a customer complaint; please collect your device' : 'e.g. Customer decided not to repair'}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={error?.fields?.reason}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Keep ticket
          </Button>
          <Button type="submit" variant="danger" busy={busy}>
            {asAdmin ? 'Close ticket' : 'Cancel ticket'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
