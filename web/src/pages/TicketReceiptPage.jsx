import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { formatPhone } from '../lib/phone';
import { DEVICE, PRIORITY, formatDateTime } from '../lib/tickets';
import { Alert, Button } from '../components/ui';

/**
 * Printable intake receipt with the customer's QR tracking code.
 * Right after booking, the QR comes from the create response; when reprinting, the server rebuilds
 * the same QR from the stored link. "Create QR code" only appears when there is no active link.
 */
export default function TicketReceiptPage() {
  const { id } = useParams();
  const location = useLocation();
  const { roles } = useAuth();
  const [ticket, setTicket] = useState(null);
  const [shop, setShop] = useState(null);
  const [tracking, setTracking] = useState(location.state?.tracking || null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const canReissue = roles.includes('FRONT_DESK');

  useEffect(() => {
    const hasQr = Boolean(location.state?.tracking);
    Promise.all([api.get(`/tickets/${id}`), api.get('/shops/me'), hasQr ? null : api.get(`/tickets/${id}/tracking-link`)])
      .then(([t, s, link]) => {
        setTicket(t.data);
        setShop(s.data);
        if (link) setTracking(link.data.tracking);
      })
      .catch((err) => setError(readError(err).message));
  }, [id, location.state]);

  const newQr = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/tickets/${id}/tracking-link`);
      setTracking(data);
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Alert>{error}</Alert>;
  if (!ticket || !shop) return <p className="text-sm text-slate-500">Loading receipt…</p>;

  return (
    <div className="mx-auto max-w-3xl">
      {/* Controls: hidden when printing */}
      <div className="mb-6 space-y-3 print:hidden">
        {location.state?.justCreated && (
          <Alert kind="success">
            Ticket <strong>{ticket.publicRef}</strong> created. Print this receipt and give it to the customer.
          </Alert>
        )}
        <Alert kind="error">{location.state?.photoWarning}</Alert>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to={`/tickets/${id}`} className="text-sm font-medium text-slate-600 hover:text-slate-900">
            ← Back to ticket
          </Link>
          <div className="flex gap-2">
            {!tracking && canReissue && (
              <Button variant="secondary" busy={busy} onClick={newQr}>
                Create QR code
              </Button>
            )}
            <Button onClick={() => window.print()}>Print receipt</Button>
          </div>
        </div>
        {!tracking && (
          <p className="text-sm text-slate-500">
            This ticket has no active QR code (it expired or was never made). Create one before printing.
          </p>
        )}
      </div>

      {/* The receipt itself */}
      <article className="rounded-xl border border-slate-200 bg-white p-8 print:rounded-none print:border-0 print:p-0">
        <header className="flex items-start justify-between gap-6 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-xl font-bold">{shop.name}</h1>
            <p className="text-sm text-slate-600">{shop.address}, {shop.city}</p>
            <p className="text-sm text-slate-600">
              {formatPhone(shop.phone)} · {shop.email}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wide text-slate-500">Repair ticket</p>
            <p className="font-mono text-2xl font-bold">{ticket.publicRef}</p>
            <p className="text-sm text-slate-600">{formatDateTime(ticket.createdAt)}</p>
          </div>
        </header>

        <div className="grid gap-6 py-6 sm:grid-cols-[1fr_auto]">
          <dl className="grid grid-cols-[9rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">Customer</dt>
            <dd className="font-medium">{ticket.customer.fullName}</dd>
            <dt className="text-slate-500">Phone</dt>
            <dd>{formatPhone(ticket.customer.phone)}</dd>
            <dt className="text-slate-500">Device</dt>
            <dd>
              {DEVICE[ticket.deviceCategory]}: {ticket.brand} {ticket.model}
            </dd>
            {ticket.serialImei && (
              <>
                <dt className="text-slate-500">Serial / IMEI</dt>
                <dd className="font-mono">{ticket.serialImei}</dd>
              </>
            )}
            <dt className="text-slate-500">Problem</dt>
            <dd className="whitespace-pre-line">{ticket.reportedIssue}</dd>
            {ticket.intakeCondition && (
              <>
                <dt className="text-slate-500">Condition</dt>
                <dd className="whitespace-pre-line">{ticket.intakeCondition}</dd>
              </>
            )}
            <dt className="text-slate-500">Accessories</dt>
            <dd>{ticket.accessories || 'None'}</dd>
            <dt className="text-slate-500">Priority</dt>
            <dd>{PRIORITY[ticket.priority]?.label}</dd>
            <dt className="text-slate-500">Received by</dt>
            <dd>{ticket.createdBy?.fullName}</dd>
          </dl>

          <div className="flex flex-col items-center text-center">
            {tracking ? (
              <>
                <img src={tracking.qrDataUrl} alt="QR code to track this repair" className="h-40 w-40" />
                <p className="mt-2 max-w-40 text-xs text-slate-600">Scan to follow your repair. No account needed.</p>
              </>
            ) : (
              <div className="flex h-40 w-40 items-center justify-center rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-500 print:hidden">
                No QR code yet
              </div>
            )}
          </div>
        </div>

        <footer className="border-t border-slate-200 pt-5 text-xs text-slate-500">
          <p>
            Keep this receipt. Quote reference <strong className="font-mono text-slate-700">{ticket.publicRef}</strong> when you call
            the shop. The device is collected only against this receipt or the customer's ID.
          </p>
          <div className="mt-10 grid grid-cols-2 gap-10">
            <p className="border-t border-slate-400 pt-1">Customer signature</p>
            <p className="border-t border-slate-400 pt-1">Shop signature</p>
          </div>
        </footer>
      </article>
    </div>
  );
}
