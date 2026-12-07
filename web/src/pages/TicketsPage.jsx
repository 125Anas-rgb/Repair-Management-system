import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { hasRole } from '../lib/labels';
import { formatPhone } from '../lib/phone';
import { DEVICE, PRIORITY, STATUS_FILTERS, formatDateTime } from '../lib/tickets';
import { Alert, PageHeader } from '../components/ui';
import { PriorityBadge, StatusBadge } from '../components/TicketBits';

const PAGE_SIZE = 20;

/** Ticket list with search and filters (FR-13). Technicians only see tickets assigned to them. */
export default function TicketsPage() {
  const { roles } = useAuth();
  const navigate = useNavigate();
  const canBook = hasRole(roles, 'FRONT_DESK');
  const seesAll = canBook || hasRole(roles, 'SHOP_ADMIN');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('OPEN');
  const [priority, setPriority] = useState('');
  const [technician, setTechnician] = useState(''); // '' all, 'none' not assigned, 'me', or a user id
  const [technicians, setTechnicians] = useState([]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const location = useLocation();
  const [notice, setNotice] = useState(location.state?.notice); // e.g. after declining a job
  useEffect(() => setNotice(location.state?.notice), [location.state]);
  // The green message disappears by itself after a few seconds.
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  // Wait until typing pauses before searching.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  // Counter staff can filter by technician, e.g. to see unassigned tickets.
  useEffect(() => {
    if (!canBook) return;
    api
      .get('/tickets/technicians')
      .then(({ data: d }) => setTechnicians(d.items))
      .catch(() => setTechnicians([]));
  }, [canBook]);

  useEffect(() => {
    const params = { page, pageSize: PAGE_SIZE };
    if (technician) params.technician = technician;
    if (search) params.q = search;
    if (status) params.status = status;
    if (priority) params.priority = priority;
    api
      .get('/tickets', { params })
      .then(({ data: d }) => {
        setData(d);
        setError(null);
      })
      .catch((err) => setError(readError(err).message));
  }, [search, status, priority, technician, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Tickets"
        description={canBook ? 'Every repair booked in your shop.' : seesAll ? 'Every repair in your shop.' : 'Repairs assigned to you.'}
        action={
          canBook && (
            <Link to="/tickets/new" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
              New ticket
            </Link>
          )
        }
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search reference, customer name or phone, brand, model, IMEI"
          aria-label="Search tickets"
          className="min-w-64 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/40"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {STATUS_FILTERS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          value={priority}
          onChange={(e) => {
            setPriority(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by priority"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">Any priority</option>
          {Object.entries(PRIORITY).map(([value, p]) => (
            <option key={value} value={value}>
              {p.label}
            </option>
          ))}
        </select>
        {canBook && (
          <select
            value={technician}
            onChange={(e) => {
              setTechnician(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by technician"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Any technician</option>
            <option value="none">Not assigned</option>
            {technicians.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>
        )}
      </div>

      {notice && <Alert kind="success">{notice}</Alert>}
      <Alert>{error}</Alert>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="whitespace-nowrap border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Reference</th>
              <th className="px-4 py-3 font-medium">Customer</th>
              <th className="px-4 py-3 font-medium">Device</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Technician</th>
              <th className="px-4 py-3 font-medium">Priority</th>
              <th className="px-4 py-3 font-medium">Booked</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!data && !error && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Loading tickets…
                </td>
              </tr>
            )}
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  {search || status !== 'OPEN' || priority || technician ? 'No tickets match these filters.' : canBook ? 'No open tickets.' : seesAll ? 'No ongoing repairs in your shop right now.' : 'No tickets are assigned to you yet.'}
                </td>
              </tr>
            )}
            {data?.items.map((t) => (
              <tr
                key={t.id}
                onClick={() => navigate(`/tickets/${t.id}`)}
                className="cursor-pointer hover:bg-slate-50"
              >
                <td className="whitespace-nowrap px-4 py-3">
                  <Link to={`/tickets/${t.id}`} className="font-mono font-semibold text-slate-900 hover:underline" onClick={(e) => e.stopPropagation()}>
                    {t.publicRef}
                  </Link>
                  {t.photoCount > 0 && <span className="ml-2 text-xs text-slate-400">{t.photoCount} photo{t.photoCount > 1 ? 's' : ''}</span>}
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium">{t.customer.fullName}</p>
                  <p className="whitespace-nowrap text-xs text-slate-500">{formatPhone(t.customer.phone)}</p>
                </td>
                <td className="px-4 py-3">
                  <p>
                    {t.brand} {t.model}
                  </p>
                  <p className="text-xs text-slate-500">{DEVICE[t.deviceCategory]}</p>
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <StatusBadge status={t.status} />
                  {t.customerWaiting && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Customer replied</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  {t.assignedTechnician?.fullName || <span className="text-slate-400">Not assigned</span>}
                  {t.assignmentStatus === 'PENDING' && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                      {canBook ? 'Not accepted yet' : 'New job'}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <PriorityBadge priority={t.priority} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatDateTime(t.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && data.total > PAGE_SIZE && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            {data.total} tickets · page {page} of {pages}
          </span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50">
              Previous
            </button>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50">
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
