import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import Logo from '../components/Logo';
import { Alert, Button, Card, Field } from '../components/ui';
import PhoneInput from '../components/PhoneInput';

const EMPTY_SHOP = { name: '', businessRegNo: '', phone: '', email: '', address: '', city: '' };
const EMPTY_ADMIN = { fullName: '', phone: '', email: '', password: '', confirm: '' };

/**
 * Shop registration (FR-63 to FR-68).
 * - Visitor: fills shop details and creates the admin account in one step.
 * - Signed-in user with no shop (FR-72): only the shop details are asked for.
 */
export default function RegisterShopPage() {
  const { user, shop: activeShop, applySession, logout } = useAuth();
  const [shop, setShop] = useState(EMPTY_SHOP);
  const [admin, setAdmin] = useState(EMPTY_ADMIN);
  const [alsoFrontDesk, setAlsoFrontDesk] = useState(true);
  const [alsoTechnician, setAlsoTechnician] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);

  // Already has a shop (or just created one): go to the dashboard, with a welcome note after registering.
  if (user && activeShop) return <Navigate to="/" replace state={{ welcome: justRegistered }} />;
  const signedIn = Boolean(user);

  const onShop = (e) => setShop((s) => ({ ...s, [e.target.name]: e.target.value }));
  const onAdmin = (e) => setAdmin((a) => ({ ...a, [e.target.name]: e.target.value }));
  const fieldError = (key) => error?.fields?.[key];

  const onSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!signedIn && admin.password !== admin.confirm) {
      setError({ message: 'Passwords do not match.', fields: { 'admin.confirm': 'Passwords do not match.' } });
      return;
    }
    setBusy(true);
    try {
      const { confirm: _confirm, ...adminBody } = admin; // confirm is only checked here, not sent
      const { data } = signedIn
        ? await api.post('/shops', { shop, alsoFrontDesk, alsoTechnician })
        : await api.post('/shops/register', { shop, admin: adminBody, alsoFrontDesk, alsoTechnician });
      setJustRegistered(true);
      applySession(data);
    } catch (err) {
      setError(readError(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-full bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between">
          <Logo />
          {signedIn ? (
            <button type="button" onClick={logout} className="text-sm text-slate-600 hover:underline">
              Sign out
            </button>
          ) : (
            <Link to="/login" className="text-sm font-medium text-brand-700 hover:underline">
              Already registered? Sign in
            </Link>
          )}
        </div>

        <h1 className="mt-10 text-3xl font-semibold">Register your repair shop</h1>
        <p className="mt-2 text-slate-500">
          {signedIn
            ? `Signed in as ${user.fullName}. Add your shop to start taking repairs.`
            : 'Create your shop and your admin account. You can add staff right after.'}
        </p>

        <form onSubmit={onSubmit} noValidate className="mt-8 space-y-6">
          <Alert>{error?.message}</Alert>

          <Card title="Shop details" description="Customers see the shop name, phone and address on their tracking page.">
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Shop name" name="name" value={shop.name} onChange={onShop} error={fieldError('shop.name')} />
              </div>
              <PhoneInput label="Shop phone" kind="any" name="phone" value={shop.phone} onChange={onShop} error={fieldError('shop.phone')} />
              <Field label="Shop email" name="email" type="email" value={shop.email} onChange={onShop} error={fieldError('shop.email')} />
              <div className="sm:col-span-2">
                <Field label="Address" name="address" value={shop.address} onChange={onShop} error={fieldError('shop.address')} />
              </div>
              <Field label="City" name="city" value={shop.city} onChange={onShop} error={fieldError('shop.city')} />
              <Field
                label="Business registration no."
                name="businessRegNo"
                optional
                hint="e.g. NTN. Helps prevent duplicate shops."
                value={shop.businessRegNo}
                onChange={onShop}
                error={fieldError('shop.businessRegNo')}
              />
            </div>
          </Card>

          {!signedIn && (
            <Card title="Your admin account" description="You sign in with this phone number. Email is optional.">
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Full name" name="fullName" autoComplete="name" value={admin.fullName} onChange={onAdmin} error={fieldError('admin.fullName')} />
                </div>
                <PhoneInput label="Mobile number" name="phone" value={admin.phone} onChange={onAdmin} error={fieldError('admin.phone')} />
                <Field label="Email" name="email" type="email" optional autoComplete="email" value={admin.email} onChange={onAdmin} error={fieldError('admin.email')} />
                <Field
                  label="Password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  hint="At least 8 characters, with a letter and a number."
                  value={admin.password}
                  onChange={onAdmin}
                  error={fieldError('admin.password')}
                />
                <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" value={admin.confirm} onChange={onAdmin} error={fieldError('admin.confirm')} />
              </div>
            </Card>
          )}

          <Card title="Your role" description="You become the shop admin: you manage staff and shop details. Tick what else you do in the shop.">
            <label className="mb-4 flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={alsoFrontDesk}
                onChange={(e) => setAlsoFrontDesk(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              <span>
                <span className="font-medium">I also work at the counter (front desk)</span>
                <span className="block text-slate-500">Book repairs, talk to customers and hand devices back. Untick if only your staff do this.</span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={alsoTechnician}
                onChange={(e) => setAlsoTechnician(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              <span>
                <span className="font-medium">I also repair devices (technician)</span>
                <span className="block text-slate-500">Tick this in a small shop where you do repairs yourself. You can change it later.</span>
              </span>
            </label>
          </Card>

          <div className="flex justify-end">
            <Button type="submit" busy={busy} className="px-6 py-2.5">
              Register shop
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
