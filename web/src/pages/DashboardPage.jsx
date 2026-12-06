import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/ui';
import { api } from '../lib/api';
import { hasRole, rolesLabel } from '../lib/labels';
import { DEVICE, formatDateTime } from '../lib/tickets';
import { StatusBadge } from '../components/TicketBits';
import { formatPhone } from '../lib/phone';

export default function DashboardPage() {
  const { user, shop, roles, isAdmin } = useAuth();
  const location = useLocation();
  const canBook = hasRole(roles, 'FRONT_DESK');
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState(null);

  useEffect(() => {
    api.get('/tickets/stats').then(({ data }) => setStats(data)).catch(() => {});
    api
      .get('/tickets', { params: { status: 'OPEN', pageSize: 5 } })
      .then(({ data }) => setRecent(data.items))
      .catch(() => {});
  }, []);

  return (
    <div className="mx-auto max-w-5xl">
      {location.state?.adminChanged && (
        <div className="mb-6">
          <Alert kind="success">{location.state.adminChanged} is now the shop admin.</Alert>
        </div>
      )}
      {location.state?.welcome && (
        <div className="mb-6">
          <Alert kind="success">
            {shop?.shopName} is registered. Your Shop ID is <strong>{shop?.shopCode}</strong>.{' '}
            <Link to="/staff" className="font-semibold underline">
              Add your staff next
            </Link>
            .
          </Alert>
        </div>
      )}

      <p className="text-sm text-slate-500">Welcome back</p>
      <h1 className="text-2xl font-semibold">{user?.fullName}</h1>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <Card label="Shop" value={shop?.shopName || 'Not set'} hint={shop?.shopCode} />
        <Card label="Your role" value={rolesLabel(roles)} hint={formatPhone(user?.phone)} />
        <Card label="Shop status" value={shop?.shopStatus ? shop.shopStatus.replace(/_/g, ' ').toLowerCase() : '—'} />
      </div>

      {isAdmin && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <QuickLink to="/staff" title="Manage staff" text="Add front desk and technicians, change roles, deactivate accounts." />
          <QuickLink to="/settings" title="Shop settings" text="Update your shop's name, phone, email and address." />
        </div>
      )}

      <div className="mt-8 flex items-end justify-between">
        <h2 className="text-lg font-semibold">{canBook ? 'Repairs' : 'Your repairs'}</h2>
        {canBook && (
          <Link to="/tickets/new" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
            New ticket
          </Link>
        )}
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-4">
        <Stat label="Open" value={stats?.open} to="/tickets" />
        <Stat label="Booked today" value={stats?.receivedToday} />
        <Stat label="Ready for pickup" value={stats?.byStatus?.READY_FOR_PICKUP ?? (stats ? 0 : undefined)} />
        <Stat label="All time" value={stats?.total} />
      </div>

      <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <p className="font-medium">Latest open tickets</p>
          <Link to="/tickets" className="text-sm font-medium text-brand-700 hover:underline">
            All tickets →
          </Link>
        </div>
        {recent && recent.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            {canBook ? 'No open tickets yet. Book the first repair with "New ticket".' : 'No tickets are assigned to you yet.'}
          </p>
        )}
        <ul className="divide-y divide-slate-100">
          {recent?.map((t) => (
            <li key={t.id}>
              <Link to={`/tickets/${t.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                <div>
                  <p className="text-sm">
                    <span className="font-mono font-semibold">{t.publicRef}</span> · {t.customer.fullName}
                  </p>
                  <p className="text-xs text-slate-500">
                    {DEVICE[t.deviceCategory]}: {t.brand} {t.model} · {formatDateTime(t.createdAt)}
                  </p>
                </div>
                <StatusBadge status={t.status} />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Card({ label, value, hint }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-lg font-semibold capitalize">{value}</p>
      {hint && <p className="mt-0.5 truncate text-sm text-slate-500">{hint}</p>}
    </div>
  );
}

function Stat({ label, value, to }) {
  const body = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value ?? '–'}</p>
    </>
  );
  return to ? (
    <Link to={to} className="rounded-xl border border-slate-200 bg-white p-5 hover:border-brand-500">
      {body}
    </Link>
  ) : (
    <div className="rounded-xl border border-slate-200 bg-white p-5">{body}</div>
  );
}

function QuickLink({ to, title, text }) {
  return (
    <Link to={to} className="bg-[#ffe09d] rounded-xl border border-slate-200 p-5 hover:border-brand-500 hover:bg-brand-50/40">
      <p className="font-semibold">{title} →</p>
      <p className="mt-1 text-sm text-slate-500">{text}</p>
    </Link>
  );
}
