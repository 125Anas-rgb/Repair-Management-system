/**
 * Password pages:
 * - ForgotPasswordPage: ask for a reset link (FR-04)
 * - ResetPasswordPage: open the link, choose a new password
 * - ChangePasswordPage: signed-in change, also forced after an admin-set password
 */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import Logo from '../components/Logo';
import { Alert, AuthShell, Button, Field } from '../components/ui';
import IdentifierInput from '../components/IdentifierInput';
import { formatPhone } from '../lib/phone';

function Panel({ title, subtitle, children }) {
  return (
    <AuthShell>
      <div className="w-full max-w-sm">
        <div className="mb-8">
          <Logo />
        </div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  // Signed in (opened from Change password): the link goes to the person's own phone.
  const { user } = useAuth();
  const signedIn = Boolean(user);
  const [identifier, setIdentifier] = useState(user?.phone || '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/auth/forgot-password', { identifier });
      setResult(data);
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title={signedIn ? 'Forgot your current password?' : 'Forgot password'}
      subtitle={signedIn ? `We will send a reset link to ${formatPhone(user.phone)}.` : 'Enter the phone number or email you sign in with.'}
    >
      {result ? (
        <div className="space-y-4">
          <Alert kind="success">{result.message}</Alert>
          {result.devResetLink && (
            <Alert kind="info">
              Development mode: SMS and email are not connected yet, so here is the link.{' '}
              <a href={result.devResetLink} className="font-semibold underline">
                Open reset link
              </a>
            </Alert>
          )}
          <p className="text-sm text-slate-500">Shop staff can also ask their shop admin to set a temporary password.</p>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <Alert>{error?.message}</Alert>
          {!signedIn && <IdentifierInput value={identifier} onChange={setIdentifier} error={error?.fields?.identifier} />}
          <Button type="submit" busy={busy} className="w-full py-2.5">
            Send reset link
          </Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm">
        <Link to={signedIn ? '/change-password' : '/login'} className="font-medium text-brand-700 hover:underline">
          {signedIn ? 'Back to change password' : 'Back to sign in'}
        </Link>
      </p>
    </Panel>
  );
}

export function ResetPasswordPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [form, setForm] = useState({ newPassword: '', confirm: '' });
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) {
      setError({ message: 'Passwords do not match.', fields: { confirm: 'Passwords do not match.' } });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/auth/reset-password', { token, newPassword: form.newPassword });
      setDone(data.message);
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  return (
    <Panel title="Choose a new password">
      {done ? (
        <div className="space-y-5">
          <Alert kind="success">{done}</Alert>
          {user ? (
            // A reset signs out every device, so sign in again with the new password.
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
              className="block w-full text-center text-sm font-medium text-brand-700 hover:underline"
            >
              Sign in with your new password
            </button>
          ) : (
            <Link to="/login" className="block text-center text-sm font-medium text-brand-700 hover:underline">
              Go to sign in
            </Link>
          )}
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <Alert>{!token ? 'This link is missing its reset code. Request a new link.' : error?.message}</Alert>
          <Field
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters, with a letter and a number."
            value={form.newPassword}
            onChange={onChange}
            error={error?.fields?.newPassword}
          />
          <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={onChange} error={error?.fields?.confirm} />
          <Button type="submit" busy={busy} disabled={!token} className="w-full py-2.5">
            Save password
          </Button>
        </form>
      )}
    </Panel>
  );
}

export function ChangePasswordPage() {
  const { user, applySession, logout } = useAuth();
  const navigate = useNavigate();
  const forced = Boolean(user?.mustChangePassword);
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) {
      setError({ message: 'Passwords do not match.', fields: { confirm: 'Passwords do not match.' } });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      applySession(data);
      navigate('/', { replace: true });
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title={forced ? 'Set your own password' : 'Change password'}
      subtitle={
        forced
          ? `Welcome, ${user?.fullName}. Your admin gave you a temporary password. Choose your own to continue.`
          : 'You will stay signed in here; other devices will be signed out.'
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Alert>{error?.message}</Alert>
        <Field
          label={forced ? 'Temporary password' : 'Current password'}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={form.currentPassword}
          onChange={onChange}
          error={error?.fields?.currentPassword}
        />
        {!forced && (
          <p className="-mt-3 text-right text-sm">
            <Link to="/forgot-password" className="font-medium text-brand-700 hover:underline">
              Forgot your current password?
            </Link>
          </p>
        )}
        <Field
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters, with a letter and a number."
          value={form.newPassword}
          onChange={onChange}
          error={error?.fields?.newPassword}
        />
        <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={onChange} error={error?.fields?.confirm} />
        <Button type="submit" busy={busy} className="w-full py-2.5">
          Save password
        </Button>
      </form>
      <p className="mt-6 text-center text-sm">
        {forced ? (
          <button type="button" onClick={logout} className="text-slate-600 hover:underline">
            Sign out
          </button>
        ) : (
          <Link to="/" className="font-medium text-brand-700 hover:underline">
            Back to dashboard
          </Link>
        )}
      </p>
    </Panel>
  );
}

export function PlatformPage() {
  const { user, logout } = useAuth();
  return (
    <Panel title="Platform owner" subtitle={`Signed in as ${user?.fullName}.`}>
      <Alert kind="info">The platform owner panel (shop counts, duplicate review, shop closure) is built in the second half of the project.</Alert>
      <Button variant="secondary" onClick={logout} className="mt-6 w-full">
        Sign out
      </Button>
    </Panel>
  );
}
