/**
 * Account screens, the same as the web pages:
 * - ForgotPasswordScreen: ask for a reset link (FR-04)
 * - ResetPasswordScreen: choose a new password with the code from the link
 * - ChangePasswordScreen: signed-in change, also forced after an admin-set password
 * - RegisterShopScreen: register a shop with its admin account (FR-63 to FR-68), or add a shop
 *   for a signed-in user who has none (FR-72)
 * - NoShopScreen: signed in without a shop (platform owner, or all memberships deactivated)
 */
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { setFlash } from '../lib/flash';
import { formatPhone } from '../lib/phone';
import { colors } from '../theme/colors';
import Logo from '../components/Logo';
import IdentifierInput from '../components/IdentifierInput';
import PhoneInput from '../components/PhoneInput';
import { Button, Card, Check, ErrorBox, Field, InfoBox, LinkText } from '../components/ui';

function Panel({ title, subtitle, children, wide }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: wide ? 16 : 24, paddingTop: 32, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          <View style={{ marginBottom: 28 }}>
            <Logo />
          </View>
          <Text style={{ fontSize: 26, fontWeight: '700', color: colors.text }}>{title}</Text>
          {subtitle ? <Text style={{ color: colors.muted, marginTop: 4, marginBottom: 20, fontSize: 15 }}>{subtitle}</Text> : <View style={{ height: 20 }} />}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const PASSWORD_HINT = 'At least 8 characters, with a letter and a number.';

export function ForgotPasswordScreen({ navigation }) {
  // Signed in (opened from Change password): the link goes to the person's own phone.
  const { user } = useAuth();
  const signedIn = Boolean(user);
  const [identifier, setIdentifier] = useState(user?.phone || '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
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

  // The reset link carries its code as ?token=...; open it inside the app.
  const devToken = result?.devResetLink?.match(/[?&]token=([^&]+)/)?.[1];

  return (
    <Panel
      title={signedIn ? 'Forgot your current password?' : 'Forgot password'}
      subtitle={signedIn ? `We will send a reset link to ${formatPhone(user.phone)}.` : 'Enter the phone number or email you sign in with.'}
    >
      {result ? (
        <View>
          <InfoBox tone="success">{result.message}</InfoBox>
          {devToken && (
            <InfoBox>
              Development mode: SMS and email are not connected yet, so the reset link is shown here.
            </InfoBox>
          )}
          {devToken && <Button title="Open reset link" onPress={() => navigation.navigate('ResetPassword', { token: decodeURIComponent(devToken) })} style={{ marginBottom: 12 }} />}
          <Button title="I have a reset code" variant="secondary" onPress={() => navigation.navigate('ResetPassword', {})} style={{ marginBottom: 12 }} />
          <Text style={{ color: colors.muted, fontSize: 14 }}>Shop staff can also ask their shop admin to set a temporary password.</Text>
        </View>
      ) : (
        <View>
          <ErrorBox>{error?.message}</ErrorBox>
          {!signedIn && <IdentifierInput value={identifier} onChange={setIdentifier} error={error?.fields?.identifier} />}
          <Button title="Send reset link" busy={busy} onPress={submit} style={{ marginTop: 8 }} />
        </View>
      )}
      <View style={{ alignItems: 'center', marginTop: 24 }}>
        {signedIn ? (
          <LinkText onPress={() => navigation.popTo('ChangePassword')}>Back to change password</LinkText>
        ) : (
          <LinkText onPress={() => navigation.popTo('Login')}>Back to sign in</LinkText>
        )}
      </View>
    </Panel>
  );
}

export function ResetPasswordScreen({ navigation, route }) {
  const { user, logout } = useAuth();
  const [token, setToken] = useState(route.params?.token || '');
  const [form, setForm] = useState({ newPassword: '', confirm: '' });
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const fromLink = Boolean(route.params?.token);

  const submit = async () => {
    if (form.newPassword !== form.confirm) {
      setError({ message: 'Passwords do not match.', fields: { confirm: 'Passwords do not match.' } });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Accept either the code or the whole link pasted from the SMS/email.
      const code = token.trim().match(/[?&]token=([^&\s]+)/)?.[1] || token.trim();
      const { data } = await api.post('/auth/reset-password', { token: decodeURIComponent(code), newPassword: form.newPassword });
      setDone(data.message);
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Choose a new password">
      {done ? (
        <View>
          <InfoBox tone="success">{done}</InfoBox>
          {user ? (
            // A reset signs out every device, so sign in again with the new password.
            <Button title="Sign in with your new password" onPress={logout} />
          ) : (
            <Button title="Go to sign in" onPress={() => navigation.popTo('Login')} />
          )}
        </View>
      ) : (
        <View>
          <ErrorBox>{error?.message}</ErrorBox>
          {!fromLink && (
            <Field label="Reset link or code" value={token} onChangeText={setToken} autoCapitalize="none" hint="Paste the link from the SMS or email." error={error?.fields?.token} />
          )}
          <Field label="New password" secureTextEntry value={form.newPassword} onChangeText={(v) => setForm((f) => ({ ...f, newPassword: v }))} hint={PASSWORD_HINT} error={error?.fields?.newPassword} />
          <Field label="Confirm new password" secureTextEntry value={form.confirm} onChangeText={(v) => setForm((f) => ({ ...f, confirm: v }))} error={error?.fields?.confirm} />
          <Button title="Save password" busy={busy} disabled={!token.trim()} onPress={submit} />
        </View>
      )}
      {!done && (
        <View style={{ alignItems: 'center', marginTop: 24 }}>
          {user ? (
            <LinkText onPress={() => navigation.popTo('ChangePassword')}>Back to change password</LinkText>
          ) : (
            <LinkText onPress={() => navigation.popTo('Login')}>Back to sign in</LinkText>
          )}
        </View>
      )}
    </Panel>
  );
}

export function ChangePasswordScreen({ navigation }) {
  const { user, applySession, logout } = useAuth();
  const forced = Boolean(user?.mustChangePassword);
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (v) => setForm((f) => ({ ...f, [key]: v }));

  const submit = async () => {
    if (form.newPassword !== form.confirm) {
      setError({ message: 'Passwords do not match.', fields: { confirm: 'Passwords do not match.' } });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/auth/change-password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      await applySession(data);
      if (!forced) {
        setFlash('Password changed. Other devices were signed out.');
        navigation.popToTop(); // back to the dashboard, without a back arrow
      }
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };

  return (
    <Panel
      title={forced ? 'Set your own password' : 'Change password'}
      subtitle={
        forced
          ? `Welcome, ${user?.fullName}. 
Your admin gave you a temporary password. Choose your own to continue.`
          : 'You will stay signed in here; other devices will be signed out.'
      }
    >
      <ErrorBox>{error?.message}</ErrorBox>
      <Field label={forced ? 'Temporary password' : 'Current password'} secureTextEntry value={form.currentPassword} onChangeText={set('currentPassword')} error={error?.fields?.currentPassword} />
      {!forced && (
        <View style={{ alignItems: 'flex-end', marginTop: -6, marginBottom: 14 }}>
          <LinkText onPress={() => navigation.navigate('ForgotPassword')}>Forgot your current password?</LinkText>
        </View>
      )}
      <Field label="New password" secureTextEntry value={form.newPassword} onChangeText={set('newPassword')} hint={PASSWORD_HINT} error={error?.fields?.newPassword} />
      <Field label="Confirm new password" secureTextEntry value={form.confirm} onChangeText={set('confirm')} error={error?.fields?.confirm} />
      <Button title="Save password" busy={busy} onPress={submit} />
      <View style={{ alignItems: 'center', marginTop: 24 }}>
        {forced ? <LinkText onPress={logout}>Sign out</LinkText> : <LinkText onPress={() => navigation.popToTop()}>Back to dashboard</LinkText>}
      </View>
    </Panel>
  );
}

const EMPTY_SHOP = { name: '', businessRegNo: '', phone: '', email: '', address: '', city: '' };
const EMPTY_ADMIN = { fullName: '', phone: '', email: '', password: '', confirm: '' };

export function RegisterShopScreen({ navigation }) {
  const { user, applySession, logout } = useAuth();
  const signedIn = Boolean(user);
  const [shop, setShop] = useState(EMPTY_SHOP);
  const [admin, setAdmin] = useState(EMPTY_ADMIN);
  const [alsoFrontDesk, setAlsoFrontDesk] = useState(true);
  const [alsoTechnician, setAlsoTechnician] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const onShop = (k) => (v) => setShop((s) => ({ ...s, [k]: v }));
  const onAdmin = (k) => (v) => setAdmin((a) => ({ ...a, [k]: v }));
  const f = (key) => error?.fields?.[key];

  const submit = async () => {
    setError(null);
    if (!signedIn && admin.password !== admin.confirm) {
      setError({ message: 'Passwords do not match.', fields: { 'admin.confirm': 'Passwords do not match.' } });
      return;
    }
    setBusy(true);
    try {
      const { confirm: _confirm, ...adminBody } = admin;
      const { data } = signedIn
        ? await api.post('/shops', { shop, alsoFrontDesk, alsoTechnician })
        : await api.post('/shops/register', { shop, admin: adminBody, alsoFrontDesk, alsoTechnician });
      setFlash({ welcome: true });
      await applySession(data); // the app switches to the dashboard by itself
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };

  return (
    <Panel
      wide
      title="Register your repair shop"
      subtitle={
        signedIn ? `Signed in as ${user.fullName}. Add your shop to start taking repairs.` : 'Create your shop and your admin account. You can add staff right after.'
      }
    >
      <ErrorBox>{error?.message}</ErrorBox>

      <Card title="Shop details" subtitle="Customers see the shop name, phone and address on their tracking page.">
        <View style={{ height: 12 }} />
        <Field label="Shop name" value={shop.name} onChangeText={onShop('name')} error={f('shop.name')} />
        <PhoneInput label="Shop phone" kind="any" value={shop.phone} onChangeText={onShop('phone')} error={f('shop.phone')} />
        <Field label="Shop email" keyboardType="email-address" autoCapitalize="none" value={shop.email} onChangeText={onShop('email')} error={f('shop.email')} />
        <Field label="Address" value={shop.address} onChangeText={onShop('address')} error={f('shop.address')} />
        <Field label="City" value={shop.city} onChangeText={onShop('city')} error={f('shop.city')} />
        <Field label="Business registration no." optional hint="e.g. NTN. Helps prevent duplicate shops." value={shop.businessRegNo} onChangeText={onShop('businessRegNo')} error={f('shop.businessRegNo')} />
      </Card>

      {!signedIn && (
        <Card title="Your admin account" subtitle="You sign in with this phone number. Email is optional.">
          <View style={{ height: 12 }} />
          <Field label="Full name" autoCapitalize="words" value={admin.fullName} onChangeText={onAdmin('fullName')} error={f('admin.fullName')} />
          <PhoneInput label="Mobile number" value={admin.phone} onChangeText={onAdmin('phone')} error={f('admin.phone')} />
          <Field label="Email" optional keyboardType="email-address" autoCapitalize="none" value={admin.email} onChangeText={onAdmin('email')} error={f('admin.email')} />
          <Field label="Password" secureTextEntry hint={PASSWORD_HINT} value={admin.password} onChangeText={onAdmin('password')} error={f('admin.password')} />
          <Field label="Confirm password" secureTextEntry value={admin.confirm} onChangeText={onAdmin('confirm')} error={f('admin.confirm')} />
        </Card>
      )}

      <Card title="Your role" subtitle="You become the shop admin: you manage staff and shop details. Tick what else you do in the shop.">
        <View style={{ height: 14 }} />
        <Check
          checked={alsoFrontDesk}
          onChange={setAlsoFrontDesk}
          title="I also work at the counter (front desk)"
          text="Book repairs, talk to customers and hand devices back. Untick if only your staff do this."
        />
        <Check
          checked={alsoTechnician}
          onChange={setAlsoTechnician}
          title="I also repair devices (technician)"
          text="Tick this in a small shop where you do repairs yourself. You can change it later."
        />
      </Card>

      <Button title="Register shop" busy={busy} onPress={submit} />
      <View style={{ alignItems: 'center', marginTop: 24 }}>
        {signedIn ? (
          <LinkText onPress={logout}>Sign out</LinkText>
        ) : (
          <LinkText onPress={() => navigation.popTo('Login')}>Already registered? Sign in</LinkText>
        )}
      </View>
    </Panel>
  );
}

export function NoShopScreen({ navigation }) {
  const { user, logout } = useAuth();
  const owner = user?.platformRole === 'PLATFORM_OWNER';
  return (
    <Panel title={owner ? 'Platform owner' : 'No shop on this account'} subtitle={`Signed in as ${user?.fullName}.`}>
      {owner ? (
        <InfoBox>The platform owner panel (shop counts, duplicate review, shop closure) is built in the second half of the project.</InfoBox>
      ) : (
        <>
          <Text style={{ color: colors.muted, marginBottom: 16 }}>
            Register your shop to start taking repairs, or ask your shop admin to reactivate your account.
          </Text>
          <Button title="Register your shop" onPress={() => navigation.navigate('RegisterShop')} style={{ marginBottom: 12 }} />
        </>
      )}
      <Button title="Change password" variant="secondary" onPress={() => navigation.navigate('ChangePassword')} style={{ marginBottom: 12 }} />
      <Button title="Sign out" variant="secondary" onPress={logout} />
    </Panel>
  );
}
