import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { readError } from '../lib/api';
import Logo from '../components/Logo';
import { Alert, Button, Field } from '../components/ui';
import IdentifierInput from '../components/IdentifierInput';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(form.identifier, form.password);
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid h-full lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-brand-900 p-12 text-white lg:flex">
        <Logo light />
        <div>
          <h1 className="max-w-md text-4xl font-semibold leading-tight">Every repair, from intake to pickup, in one place.</h1>
          <p className="mt-4 max-w-md text-brand-100">
            Create tickets, assign technicians, track progress on web and mobile, and let customers follow their repair with
            a QR code.
          </p>
        </div>
        <p className="text-sm text-brand-100/70">Final Year Project · Device Repair Tracking System</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h2 className="text-2xl font-semibold">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Staff sign in to manage your shop's repairs.</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
            <Alert>{error?.message}</Alert>
            <IdentifierInput
              value={form.identifier}
              onChange={(identifier) => setForm((f) => ({ ...f, identifier }))}
              error={error?.fields?.identifier}
            />
            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={form.password}
              onChange={onChange}
              error={error?.fields?.password}
            />
            <div className="flex justify-end">
              <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">
                Forgot password?
              </Link>
            </div>
            <Button type="submit" busy={busy} className="w-full py-2.5">
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            New repair shop?{' '}
            <Link to="/register" className="font-medium text-brand-700 hover:underline">
              Register your shop
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
