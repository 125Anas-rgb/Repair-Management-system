import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/ui';
import { rolesLabel } from '../lib/labels';
import { formatPhone } from '../lib/phone';

export default function DashboardPage() {
  const { user, shop, roles, isAdmin } = useAuth();
  const location = useLocation();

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

      <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <p className="font-medium">Ticket counts, workload and recent repairs will appear here.</p>
        <p className="mt-1 text-sm text-slate-500">Ticket intake arrives in milestone 3 (1 to 3 Dec).</p>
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

function QuickLink({ to, title, text }) {
  return (
    <Link to={to} className="rounded-xl border border-slate-200 bg-white p-5 hover:border-brand-500 hover:bg-brand-50/40">
      <p className="font-semibold">{title} →</p>
      <p className="mt-1 text-sm text-slate-500">{text}</p>
    </Link>
  );
}
