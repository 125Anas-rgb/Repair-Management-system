import { useCallback, useEffect, useState } from 'react';
import { api, readError } from '../lib/api';
import { Alert, BackToDashboard, Badge, Button, Field, Modal, PageHeader } from '../components/ui';
import { ROLE_FILTERS, ROLE_LABEL, WORK_CHOICES, choiceToRoles, rolesToChoice } from '../lib/labels';
import { formatPhone } from '../lib/phone';
import PhoneInput from '../components/PhoneInput';

const STATUS_TABS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Deactivated' },
  { value: 'all', label: 'All' },
];

const ROLE_TONE = { SHOP_ADMIN: 'teal', FRONT_DESK: 'amber', TECHNICIAN: 'slate' };

/**
 * Staff management for shop admins (FR-06, FR-07, FR-69, FR-70):
 * list, add, edit, set work roles (front desk, technician or both), deactivate or reactivate,
 * set a temporary password. The shop's single admin is changed in Shop settings.
 */
export default function StaffPage() {
  const [staff, setStaff] = useState([]);
  const [status, setStatus] = useState('active');
  const [role, setRole] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState(null); // { type: 'add' | 'edit' | 'password' | 'toggle', member? }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/staff', { params: { status, ...(role ? { role } : {}) } });
      setStaff(data);
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setLoading(false);
    }
  }, [status, role]);

  useEffect(() => {
    load();
  }, [load]);

  const done = (message) => {
    setModal(null);
    setNotice(message);
    load();
  };

  return (
    <div className="mx-auto max-w-5xl">
      <BackToDashboard />
      <PageHeader
        title="Staff"
        description="People who can sign in to your shop. Each person signs in with their own phone number."
        action={<Button onClick={() => setModal({ type: 'add' })}>Add staff</Button>}
      />

      <div className="mb-4 space-y-3">
        <Alert kind="success">{notice}</Alert>
        <Alert>{error}</Alert>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setStatus(t.value)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                status === t.value ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <select
          value={role}
          onChange={(e) => setRole(e.target.value)}
          aria-label="Filter by role"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {ROLE_FILTERS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="whitespace-nowrap border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Phone</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Last sign-in</th>
              <th className="px-4 py-3" aria-label="Actions" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Loading staff…
                </td>
              </tr>
            )}
            {!loading && staff.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No staff match this filter.
                </td>
              </tr>
            )}
            {!loading &&
              staff.map((m) => (
                <tr key={m.memberId} className={m.isActive ? '' : 'bg-slate-50/60 text-slate-500'}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">
                      {m.fullName}
                      {m.isYou && <span className="ml-1 text-xs font-normal text-slate-500">(you)</span>}
                    </p>
                    <p className="text-xs text-slate-500">{m.email || 'No email'}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatPhone(m.phone)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {/* Admin always includes front desk, so only show the extra technician badge. */}
                      {m.roles.map((r) => (
                        <Badge key={r} tone={ROLE_TONE[r]}>
                          {ROLE_LABEL[r]}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {m.isActive ? <Badge tone="green">Active</Badge> : <Badge>Deactivated</Badge>}
                    {m.mustChangePassword && m.isActive && (
                      <p className="mt-1 text-xs text-amber-700">Temporary password</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {m.lastLoginAt ? new Date(m.lastLoginAt).toLocaleString() : 'Never'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" className="px-2 py-1" onClick={() => setModal({ type: 'edit', member: m })}>
                        Edit
                      </Button>
                      {!m.isYou && !m.isAdmin && (
                        <>
                          <Button variant="ghost" className="px-2 py-1" onClick={() => setModal({ type: 'password', member: m })}>
                            Password
                          </Button>
                          <Button
                            variant="ghost"
                            className={`px-2 py-1 ${m.isActive ? 'text-red-600' : 'text-brand-700'}`}
                            onClick={() => setModal({ type: 'toggle', member: m })}
                          >
                            {m.isActive ? 'Deactivate' : 'Reactivate'}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {modal?.type === 'add' && <StaffFormModal onClose={() => setModal(null)} onDone={done} />}
      {modal?.type === 'edit' && <StaffFormModal member={modal.member} onClose={() => setModal(null)} onDone={done} />}
      {modal?.type === 'password' && <PasswordModal member={modal.member} onClose={() => setModal(null)} onDone={done} />}
      {modal?.type === 'toggle' && <ToggleModal member={modal.member} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}

/** Add a new staff member, or edit an existing one when `member` is given. */
function StaffFormModal({ member, onClose, onDone }) {
  const editing = Boolean(member);
  const editingAdmin = editing && member.isAdmin;
  const [form, setForm] = useState({
    fullName: member?.fullName || '',
    phone: member?.phone || '',
    email: member?.email || '',
    work: member ? rolesToChoice(member.roles) : 'TECHNICIAN',
    adminDesk: Boolean(member?.roles.includes('FRONT_DESK')),
    adminTech: Boolean(member?.roles.includes('TECHNICIAN')),
    password: '',
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  const roles = editingAdmin
    ? [...(form.adminDesk ? ['FRONT_DESK'] : []), ...(form.adminTech ? ['TECHNICIAN'] : [])]
    : choiceToRoles(form.work);

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { fullName: form.fullName, phone: form.phone, email: form.email, roles };
      if (editing) {
        await api.patch(`/staff/${member.memberId}`, body);
        onDone(`${form.fullName} was updated.`);
      } else {
        await api.post('/staff', { ...body, password: form.password });
        onDone(`${form.fullName} was added. Share the temporary password with them; they will choose their own at first sign-in.`);
      }
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={editing ? 'Edit staff member' : 'Add staff member'} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Alert>{error?.message}</Alert>
        <Field label="Full name" name="fullName" value={form.fullName} onChange={onChange} error={error?.fields?.fullName} />
        <PhoneInput label="Mobile number" name="phone" value={form.phone} onChange={onChange} error={error?.fields?.phone} />
        <Field label="Email" name="email" type="email" optional value={form.email} onChange={onChange} error={error?.fields?.email} />

        {editingAdmin ? (
          <fieldset className="rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Role</legend>
            <p className="text-sm text-slate-600">
              <span className="font-medium">Shop admin.</span> Manages staff and shop details, sees every ticket and can close one that
              has a problem. Tick what else this person does:
            </p>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.adminDesk}
                onChange={(e) => setForm((f) => ({ ...f, adminDesk: e.target.checked }))}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              <span>
                <span className="font-medium">Also works front desk</span>
                <span className="block text-xs text-slate-500">Books tickets, talks to customers, hands devices back.</span>
              </span>
            </label>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.adminTech}
                onChange={(e) => setForm((f) => ({ ...f, adminTech: e.target.checked }))}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              <span>
                <span className="font-medium">Also works as technician</span>
                <span className="block text-xs text-slate-500">Can be assigned repairs.</span>
              </span>
            </label>
            <p className="mt-3 text-xs text-slate-500">To hand the admin role to someone else, use Shop settings → Change shop admin.</p>
          </fieldset>
        ) : (
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Works as</legend>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
              {WORK_CHOICES.map((c) => (
                <label
                  key={c.value}
                  className={`cursor-pointer rounded-lg border p-3 text-sm ${
                    form.work === c.value ? 'border-brand-600 bg-brand-50/60 ring-1 ring-brand-600' : 'border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="work"
                    value={c.value}
                    checked={form.work === c.value}
                    onChange={onChange}
                    className="sr-only"
                  />
                  <span className="block font-medium">{c.label}</span>
                  <span className="mt-0.5 block text-xs text-slate-500">{c.text}</span>
                </label>
              ))}
            </div>
            {error?.fields?.roles && <span className="mt-1 block text-xs text-red-600">{error.fields.roles}</span>}
          </fieldset>
        )}

        {!editing && (
          <Field
            label="Temporary password"
            name="password"
            type="text"
            autoComplete="off"
            hint="At least 8 characters with a letter and a number. They change it at first sign-in."
            value={form.password}
            onChange={onChange}
            error={error?.fields?.password}
          />
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            {editing ? 'Save changes' : 'Add staff'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function PasswordModal({ member, onClose, onDone }) {
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post(`/staff/${member.memberId}/reset-password`, { newPassword });
      onDone(data.message);
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={`Set temporary password for ${member.fullName}`} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Alert>{error?.message}</Alert>
        <p className="text-sm text-slate-600">They will be signed out everywhere and must choose a new password at next sign-in.</p>
        <Field
          label="Temporary password"
          name="newPassword"
          type="text"
          autoComplete="off"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          error={error?.fields?.newPassword}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            Set password
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ToggleModal({ member, onClose, onDone }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const deactivating = member.isActive;

  const onConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/staff/${member.memberId}`, { isActive: !deactivating });
      onDone(`${member.fullName} was ${deactivating ? 'deactivated' : 'reactivated'}.`);
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={deactivating ? `Deactivate ${member.fullName}?` : `Reactivate ${member.fullName}?`} onClose={onClose}>
      <div className="space-y-4">
        <Alert>{error?.message}</Alert>
        <p className="text-sm text-slate-600">
          {deactivating
            ? 'They are signed out of this shop immediately and cannot sign in until reactivated. Their past work stays in the records.'
            : 'They can sign in again with their existing password.'}
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={deactivating ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
            {deactivating ? 'Deactivate' : 'Reactivate'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
