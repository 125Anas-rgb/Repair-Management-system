import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, readError } from '../lib/api';
import { formatPhone } from '../lib/phone';
import { DEVICE, STATUS, formatDate, formatDateTime, formatRs } from '../lib/tickets';
import Logo from '../components/Logo';
import { StatusBadge, TextArea } from '../components/TicketBits';
import { Alert, Button, Modal } from '../components/ui';

// The customer sees five simple stages; the detailed statuses fall inside them.
const STAGES = ['Received', 'Checking', 'Repairing', 'Ready', 'Collected'];
const STAGE_OF = {
  RECEIVED: 0,
  DIAGNOSING: 1,
  AWAITING_APPROVAL: 1,
  AWAITING_PARTS: 1,
  REPAIRING: 2,
  QUALITY_CHECK: 2,
  READY_FOR_PICKUP: 3,
  COMPLETED: 4,
};

// What each status means, in the customer's words.
const EXPLAIN = {
  RECEIVED: 'The shop has received your device. A technician will check it soon.',
  DIAGNOSING: 'A technician is checking what is wrong with your device.',
  AWAITING_APPROVAL: 'The shop needs your approval before repairing. Please choose below.',
  AWAITING_PARTS: 'The repair needs parts from you. Please bring them to the shop, then confirm below.',
  REPAIRING: 'Your device is being repaired.',
  QUALITY_CHECK: 'The repair is done and your device is being tested.',
  READY_FOR_PICKUP: 'Your device is ready. Bring your receipt to collect it.',
  COMPLETED: 'You have collected your device. Thank you!',
  CANCELLED: 'This repair was cancelled.',
  UNREPAIRABLE: 'The shop could not repair your device.',
};

/**
 * Public tracking page opened from the QR code on the receipt (FR-18 to FR-24, FR-29).
 * No sign-in: the token in the address is the key. Shows only what the customer may see.
 */
export default function TrackPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [checkedAt, setCheckedAt] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setBusy(true);
    return api
      .get(`/track/${encodeURIComponent(token)}`)
      .then(({ data: d }) => {
        setData(d);
        setError(null);
        setCheckedAt(new Date());
      })
      .catch((err) => setError(readError(err).message))
      .finally(() => setBusy(false));
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  // While the shop is waiting for the customer's answer, check for replies every 20 seconds.
  const waiting = ['AWAITING_APPROVAL', 'AWAITING_PARTS'].includes(data?.ticket.status);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(() => {
      api
        .get(`/track/${encodeURIComponent(token)}`)
        .then(({ data: d }) => {
          setData(d);
          setCheckedAt(new Date());
        })
        .catch(() => {});
    }, 20000);
    return () => clearInterval(timer);
  }, [waiting, token]);

  return (
    <div className="min-h-full">
      <header className="bg-brand-600">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <Logo light />
          <span className="text-xs font-medium text-white">Repair tracking</span>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-6">
        {!data && !error && <p className="text-center text-sm text-slate-500">Loading your repair…</p>}
        {error && !data && (
          <section className="rounded-xl border border-slate-200 bg-white p-6 text-center">
            <p className="text-lg font-semibold">Link not working</p>
            <p className="mt-2 text-sm text-slate-600">{error}</p>
          </section>
        )}
        {data && <Tracking data={data} token={token} onChange={setData} onRefresh={load} busy={busy} checkedAt={checkedAt} />}
      </main>
    </div>
  );
}

function Tracking({ data, token, onChange, onRefresh, busy, checkedAt }) {
  const { ticket, shop, timeline } = data;
  const stage = STAGE_OF[ticket.status];
  const stopped = ticket.status === 'CANCELLED' || ticket.status === 'UNREPAIRABLE';
  // While an approval request is open its own box shows the request, so the message is not repeated here.
  const approvalOpen = ['AWAITING_APPROVAL', 'AWAITING_PARTS'].includes(ticket.status) && data.approval?.status === 'PENDING';
  const lastMessage = approvalOpen ? null : [...timeline].reverse().find((e) => e.status === ticket.status)?.message;
  const needsCollection = stopped && !ticket.deviceReturnedAt;

  return (
    <>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-slate-500">{shop.name}</p>
          {/* Refresh sits right above the status, where the customer looks for news. */}
          <button
            type="button"
            onClick={onRefresh}
            disabled={busy}
            title={checkedAt ? `Updated ${formatDateTime(checkedAt)}` : undefined}
            className="text-sm font-semibold text-brand-700 hover:underline disabled:opacity-60"
          >
            {busy ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-mono text-xl font-bold">{ticket.publicRef}</h1>
          <StatusBadge status={ticket.status} />
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {DEVICE[ticket.deviceCategory]}: {ticket.brand} {ticket.model} · received {formatDate(ticket.receivedAt)}
        </p>

        {!stopped && (
          <ol className="mt-5 grid grid-cols-5 gap-1" aria-label="Repair progress">
            {STAGES.map((name, i) => (
              <li key={name} className="text-center">
                <div className={`h-1.5 rounded-full ${i <= stage ? 'bg-brand-600' : 'bg-slate-200'}`} />
                <span className={`mt-1.5 block text-[11px] ${i === stage ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
                  {name}
                </span>
              </li>
            ))}
          </ol>
        )}

        <div className={`mt-5 rounded-lg p-4 ${stopped ? 'bg-red-50' : ticket.status === 'READY_FOR_PICKUP' ? 'bg-emerald-50' : 'bg-brand-50'}`}>
          <p className="font-medium">{EXPLAIN[ticket.status]}</p>
          {lastMessage && <p className="mt-1 text-sm text-slate-700">Message from the shop: {lastMessage}</p>}
          {needsCollection && <p className="mt-1 text-sm text-slate-700">Please collect your device from the shop.</p>}
          {ticket.deviceReturnedAt && ticket.status !== 'COMPLETED' && (
            <p className="mt-1 text-sm text-slate-700">Device returned on {formatDate(ticket.deviceReturnedAt)}.</p>
          )}
        </div>
      </section>

      {data.approval && <ApprovalBox data={data} token={token} onChange={onChange} />}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold">Updates</h2>
        <ol className="relative mt-4 space-y-5 border-l border-slate-200 pl-5">
          {[...timeline].reverse().map((e, i) => (
            <li key={`${e.status}-${e.at}`} className="relative">
              <span
                className={`absolute -left-[1.62rem] top-1 h-3 w-3 rounded-full border-2 border-white ${i === 0 ? 'bg-brand-600' : 'bg-slate-300'}`}
              />
              <p className="text-sm font-medium">{STATUS[e.status]?.label}</p>
              {e.message && <p className="text-sm text-slate-600">{e.message}</p>}
              <p className="text-xs text-slate-500">{formatDateTime(e.at)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold">Your problem description</h2>
        <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{ticket.reportedIssue}</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold">Contact the shop</h2>
        <p className="mt-2 font-medium">{shop.name}</p>
        <p className="text-sm text-slate-600">
          {shop.address}, {shop.city}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href={`tel:${shop.phone}`} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
            Call {formatPhone(shop.phone)}
          </a>
          {shop.email && (
            <a href={`mailto:${shop.email}?subject=${encodeURIComponent(`Repair ${ticket.publicRef}`)}`} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Email
            </a>
          )}
        </div>
        <p className="mt-3 text-xs text-slate-500">Quote your reference {ticket.publicRef} when you contact the shop.</p>
      </section>
    </>
  );
}

/**
 * The shop's approval request (FR-26, FR-29). While it is open the customer can approve, decline,
 * send a message (opens the conversation for this request) or call the shop.
 */
function ApprovalBox({ data, token, onChange }) {
  const { approval, ticket, shop } = data;
  const [modal, setModal] = useState(null); // 'approve' | 'decline' | 'parts' | 'chat'
  const parts = approval.kind === 'PARTS';
  const open = approval.status === 'PENDING' && ticket.status === (parts ? 'AWAITING_PARTS' : 'AWAITING_APPROVAL');
  const shopMessages = approval.messages.filter((m) => m.from === 'SHOP').length;

  const done = (next) => {
    onChange(next);
    if (modal !== 'chat') setModal(null);
  };

  return (
    <section className={`rounded-xl border bg-white p-5 ${open ? 'border-amber-300' : 'border-slate-200'}`}>
      <h2 className="text-base font-semibold">
        {parts ? (open ? 'Parts needed from you' : 'Parts request') : open ? 'Your approval is needed' : 'Approval request'}
      </h2>
      <div className="mt-3 rounded-lg bg-slate-50 p-4">
        {parts && <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Please provide</p>}
        <p className="font-semibold">{approval.title}</p>
        {approval.estimatedCost != null && <p className="mt-1 text-lg font-bold">{formatRs(approval.estimatedCost)}</p>}
        {approval.details && <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{approval.details}</p>}
        <p className="mt-2 text-xs text-slate-500">Sent by the shop {formatDateTime(approval.createdAt)}</p>
      </div>

      {open && parts && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button className="col-span-2" onClick={() => setModal('parts')}>
            I have provided the parts
          </Button>
          <Button variant="secondary" onClick={() => setModal('chat')}>
            Message{approval.messages.length ? ` (${approval.messages.length})` : ''}
          </Button>
          <a
            href={`tel:${shop.phone}`}
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Call the shop
          </a>
        </div>
      )}
      {open && !parts ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button onClick={() => setModal('approve')}>Approve</Button>
          <Button variant="secondary" className="!border-red-300 !text-red-700" onClick={() => setModal('decline')}>
            Decline
          </Button>
          <Button variant="secondary" onClick={() => setModal('chat')}>
            Message{approval.messages.length ? ` (${approval.messages.length})` : ''}
          </Button>
          <a
            href={`tel:${shop.phone}`}
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Call the shop
          </a>
        </div>
      ) : open ? null : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-slate-700">
            {approval.status === 'APPROVED' && `Approved ${approval.decidedBy === 'CUSTOMER' ? 'by you' : 'with the shop'}, ${formatDateTime(approval.decidedAt)}.`}
            {approval.status === 'DECLINED' && `Declined ${approval.decidedBy === 'CUSTOMER' ? 'by you' : 'with the shop'}, ${formatDateTime(approval.decidedAt)}.`}
            {approval.status === 'PROVIDED' && `You confirmed you provided the parts, ${formatDateTime(approval.decidedAt)}.`}
            {approval.status === 'WITHDRAWN' && 'The shop withdrew this request.'}
          </span>
          {approval.messages.length > 0 && (
            <button type="button" onClick={() => setModal('chat')} className="font-semibold text-brand-700 hover:underline">
              View conversation
            </button>
          )}
        </div>
      )}
      {open && shopMessages > 0 && <p className="mt-2 text-xs text-slate-500">The shop has replied. Open Message to read it.</p>}

      {modal === 'approve' && <DecisionModal kind="approve" data={data} token={token} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'decline' && <DecisionModal kind="decline" data={data} token={token} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'parts' && <DecisionModal kind="parts" data={data} token={token} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'chat' && <ChatPanel data={data} token={token} open={open} onClose={() => setModal(null)} onChange={onChange} />}
    </section>
  );
}

function DecisionModal({ kind, data, token, onClose, onDone }) {
  const { approval } = data;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const approve = kind === 'approve';
  const parts = kind === 'parts';
  const path = parts ? 'parts/provided' : `approval/${kind}`;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data: next } = await api.post(`/track/${encodeURIComponent(token)}/${path}`, kind === 'decline' ? { reason } : {});
      onDone(next);
    } catch (err) {
      setError(readError(err).message);
      setBusy(false);
    }
  };

  return (
    <Modal open title={parts ? 'Parts provided?' : approve ? 'Approve the repair?' : 'Decline the repair?'} onClose={onClose}>
      <div className="space-y-4">
        <Alert>{error}</Alert>
        <p className="text-sm text-slate-700">
          <strong>{approval.title}</strong>
          {approval.estimatedCost != null && <> for {formatRs(approval.estimatedCost)}</>}.
        </p>
        <p className="text-sm text-slate-600">
          {parts
            ? 'Confirm only if you have given these parts to the shop. The technician will then check your device again.'
            : approve
              ? 'The shop will start the repair. You can follow it on this page.'
              : 'The repair will be cancelled and your device will be ready to collect from the shop.'}
        </p>
        {kind === 'decline' && (
          <TextArea label="Reason" name="reason" optional placeholder="e.g. Too expensive" value={reason} onChange={(e) => setReason(e.target.value)} />
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button variant={kind === 'decline' ? 'danger' : 'primary'} busy={busy} onClick={submit}>
            {parts ? 'Yes, I provided them' : approve ? 'Yes, approve' : 'Yes, decline'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** A small conversation about this one approval request. */
function ChatPanel({ data, token, open, onClose, onChange }) {
  const { approval } = data;
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [approval.messages.length]);

  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data: next } = await api.post(`/track/${encodeURIComponent(token)}/approval/messages`, { body });
      setBody('');
      onChange(next);
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={`${approval.kind === 'PARTS' ? 'Parts request' : 'Approval request'}: ${approval.title}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="max-h-[50vh] space-y-2 overflow-y-auto rounded-lg bg-slate-50 p-3">
          {approval.messages.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-500">Ask the shop anything about this repair before you decide.</p>
          )}
          {approval.messages.map((m) => (
            <div key={`${m.from}-${m.at}`} className={`flex ${m.from === 'YOU' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${m.from === 'YOU' ? 'bg-brand-600 text-white' : 'bg-white ring-1 ring-slate-200'}`}>
                {m.from === 'SHOP' && <p className="text-xs font-semibold text-slate-500">{data.shop.name}</p>}
                <p className="whitespace-pre-line">{m.body}</p>
                <p className={`mt-0.5 text-[11px] ${m.from === 'YOU' ? 'text-white/80' : 'text-slate-400'}`}>{formatDateTime(m.at)}</p>
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>
        <Alert>{error}</Alert>
        {open ? (
          <form onSubmit={send} className="flex gap-2">
            <input
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write a message"
              aria-label="Write a message"
              maxLength={1000}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
            <Button type="submit" busy={busy} disabled={!body.trim()}>
              Send
            </Button>
          </form>
        ) : (
          <p className="text-center text-xs text-slate-500">This request is closed.</p>
        )}
        <p className="text-center text-xs text-slate-500">The shop member replies here</p>
      </div>
    </Modal>
  );
}
