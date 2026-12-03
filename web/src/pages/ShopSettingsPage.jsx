import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { Alert, BackToDashboard, Badge, Button, Card, Field, Modal, PageHeader } from '../components/ui';
import { rolesLabel, WORK_CHOICES } from '../lib/labels';
import PhoneInput from '../components/PhoneInput';

const FIELDS = ['name', 'businessRegNo', 'phone', 'email', 'address', 'city'];

/** Shop profile, editable by the shop admin (FR-73). */
export default function ShopSettingsPage() {
  const { user, refreshMe } = useAuth();
  const [changingAdmin, setChangingAdmin] = useState(false);
  const [shop, setShop] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get('/shops/me')
      .then(({ data }) => {
        setShop(data);
        setForm(Object.fromEntries(FIELDS.map((k) => [k, data[k] || ''])));
      })
      .catch((err) => setError(readError(err)));
  }, []);

  if (!form) {
    return <div className="text-sm text-slate-500">{error ? error.message : 'Loading shop…'}</div>;
  }

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  // Send only what changed.
  const changes = Object.fromEntries(FIELDS.filter((k) => form[k] !== (shop[k] || '')).map((k) => [k, form[k]]));
  const dirty = Object.keys(changes).length > 0;

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { data } = await api.patch('/shops/me', changes);
      setShop(data);
      setForm(Object.fromEntries(FIELDS.map((k) => [k, data[k] || ''])));
      setNotice('Shop details saved.');
      if (changes.name) await refreshMe(); // update the shop name in the sidebar
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <BackToDashboard />
      <PageHeader title="Shop settings" description="These details appear on tickets and on the customer tracking page." />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Info label="Shop ID" value={shop.shopCode} />
        <Info label="Status" value={<Badge tone={shop.status === 'ACTIVE' ? 'green' : 'amber'}>{shop.status.replace(/_/g, ' ').toLowerCase()}</Badge>} />
        <Info label="Staff" value={`${shop.staffCount.active} active`} />
      </div>

      <form onSubmit={onSubmit} noValidate>
        <Card title="Shop details">
          <div className="space-y-4">
            <Alert kind="success">{notice}</Alert>
            <Alert>{error?.message}</Alert>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Shop name" name="name" value={form.name} onChange={onChange} error={error?.fields?.name} />
              </div>
              <PhoneInput key={shop.phone} label="Shop phone" kind="any" name="phone" value={form.phone} onChange={onChange} error={error?.fields?.phone} />
              <Field label="Shop email" name="email" type="email" value={form.email} onChange={onChange} error={error?.fields?.email} />
              <div className="sm:col-span-2">
                <Field label="Address" name="address" value={form.address} onChange={onChange} error={error?.fields?.address} />
              </div>
              <Field label="City" name="city" value={form.city} onChange={onChange} error={error?.fields?.city} />
              <Field
                label="Business registration no."
                name="businessRegNo"
                optional
                value={form.businessRegNo}
                onChange={onChange}
                error={error?.fields?.businessRegNo}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                disabled={!dirty || busy}
                onClick={() => setForm(Object.fromEntries(FIELDS.map((k) => [k, shop[k] || ''])))}
              >
                Discard
              </Button>
              <Button type="submit" busy={busy} disabled={!dirty}>
                Save changes
              </Button>
            </div>
          </div>
        </Card>
      </form>

      <Card
        className="mt-6"
        title="Shop admin"
        description="Each shop has exactly one admin. Only the admin manages staff and shop settings."
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-medium">{user?.fullName} (you)</p>
            <p className="text-sm text-slate-500">Hand the admin role to another staff member, for example when the shop changes owner.</p>
          </div>
          <Button variant="secondary" onClick={() => setChangingAdmin(true)}>
            Change shop admin
          </Button>
        </div>
      </Card>

      {changingAdmin && <ChangeAdminModal onClose={() => setChangingAdmin(false)} />}
    </div>
  );
}

/**
 * Change shop admin: pick an active staff member, choose what you become afterwards
 * (front desk, technician, both, or leave the shop), and confirm with your password.
 */
function ChangeAdminModal({ onClose }) {
  const { applySession } = useAuth();
  const navigate = useNavigate();
  const [staff, setStaff] = useState(null);
  const [form, setForm] = useState({ newAdminMemberId: '', after: 'FRONT_DESK', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get('/staff', { params: { status: 'active' } })
      .then(({ data }) => setStaff(data.filter((m) => !m.isYou)))
      .catch((err) => setError(readError(err)));
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const chosen = staff?.find((m) => m.memberId === form.newAdminMemberId);
  const afterChoices = [...WORK_CHOICES, { value: 'LEAVE', label: 'Leave shop', text: 'You lose access to this shop' }];

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/shops/me/transfer-admin', form);
      applySession(data);
      // Without the admin role this page is no longer allowed: go to the dashboard (or to "no shop" if you left).
      navigate('/', { replace: true, state: { adminChanged: data.newAdmin.fullName } });
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };

  return (
    <Modal open title="Change shop admin" onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Alert>{error?.message}</Alert>

        <label className="block">
          <span className="text-sm font-medium text-slate-700">New shop admin</span>
          <select
            value={form.newAdminMemberId}
            onChange={set('newAdminMemberId')}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">{staff ? 'Choose a staff member…' : 'Loading staff…'}</option>
            {staff?.map((m) => (
              <option key={m.memberId} value={m.memberId} disabled={m.mustChangePassword}>
                {m.fullName} · {rolesLabel(m.roles)}
                {m.mustChangePassword ? ' (must set own password first)' : ''}
              </option>
            ))}
          </select>
          {staff && staff.length === 0 && (
            <span className="mt-1 block text-xs text-slate-500">Add the person as staff first, then make them admin.</span>
          )}
          {chosen && (
            <span className="mt-1 block text-xs text-slate-500">They keep their current work ({rolesLabel(chosen.roles)}) and become admin.</span>
          )}
        </label>

        <fieldset>
          <legend className="text-sm font-medium text-slate-700">After the change, you will be</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {afterChoices.map((c) => (
              <label
                key={c.value}
                className={`cursor-pointer rounded-lg border p-3 text-sm ${
                  form.after === c.value
                    ? c.value === 'LEAVE'
                      ? 'border-red-500 bg-red-50 ring-1 ring-red-500'
                      : 'border-brand-600 bg-brand-50/60 ring-1 ring-brand-600'
                    : 'border-slate-300 hover:bg-slate-50'
                }`}
              >
                <input type="radio" name="after" value={c.value} checked={form.after === c.value} onChange={set('after')} className="sr-only" />
                <span className="block font-medium">{c.label}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{c.text}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <Field
          label="Your password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={set('password')}
          error={error?.fields?.password}
        />

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant={form.after === 'LEAVE' ? 'danger' : 'primary'} busy={busy} disabled={!form.newAdminMemberId || !form.password}>
            Make {chosen ? chosen.fullName.split(' ')[0] : 'them'} admin
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Info({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <div className="mt-1.5 font-semibold capitalize">{value}</div>
    </div>
  );
}
