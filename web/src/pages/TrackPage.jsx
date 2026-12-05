import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, readError } from '../lib/api';
import { formatPhone } from '../lib/phone';
import { DEVICE, STATUS, formatDate, formatDateTime } from '../lib/tickets';
import Logo from '../components/Logo';
import { StatusBadge } from '../components/TicketBits';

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
  AWAITING_APPROVAL: 'The shop needs your approval before repairing. Please call the shop to agree or decline.',
  AWAITING_PARTS: 'The repair is waiting for a spare part to arrive.',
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

  return (
    <div className="min-h-full bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <Logo />
          <span className="text-xs text-slate-500">Repair tracking</span>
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
        {data && <Tracking data={data} />}
        {data && (
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Checked {checkedAt && formatDateTime(checkedAt)}</span>
            <button type="button" onClick={load} disabled={busy} className="font-semibold text-brand-700 hover:underline disabled:opacity-60">
              {busy ? 'Checking…' : 'Check again'}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function Tracking({ data }) {
  const { ticket, shop, timeline } = data;
  const stage = STAGE_OF[ticket.status];
  const stopped = ticket.status === 'CANCELLED' || ticket.status === 'UNREPAIRABLE';
  const lastMessage = [...timeline].reverse().find((e) => e.status === ticket.status)?.message;
  const needsCollection = stopped && !ticket.deviceReturnedAt;

  return (
    <>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <p className="text-sm text-slate-500">{shop.name}</p>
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
