/** Shop profile, editable by the shop admin (FR-73), and Change shop admin: the same as the web page. */
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { setFlash } from '../lib/flash';
import { WORK_CHOICES, rolesLabel } from '../lib/labels';
import { colors } from '../theme/colors';
import { clay } from '../theme/clay';
import PhoneInput from '../components/PhoneInput';
import { Badge, Button, Card, ChoiceCards, ErrorBox, Field, InfoBox, PageHeader, Select, Sheet, styles as ui } from '../components/ui';

const FIELDS = ['name', 'businessRegNo', 'phone', 'email', 'address', 'city'];
const toForm = (data) => Object.fromEntries(FIELDS.map((k) => [k, data[k] || '']));

export default function ShopSettingsScreen() {
  const { user, refreshMe } = useAuth();
  const [changingAdmin, setChangingAdmin] = useState(false);
  const [shop, setShop] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0); // remounts the phone field after Discard / Save

  useEffect(() => {
    api
      .get('/shops/me')
      .then(({ data }) => {
        setShop(data);
        setForm(toForm(data));
      })
      .catch((err) => setError(readError(err)));
  }, []);

  if (!form) {
    return (
      <View style={{ flex: 1, padding: 16, backgroundColor: colors.bg }}>
        {error ? <ErrorBox>{error.message}</ErrorBox> : <ActivityIndicator color={colors.brand} style={{ marginTop: 24 }} />}
      </View>
    );
  }

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  // Send only what changed.
  const changes = Object.fromEntries(FIELDS.filter((k) => form[k] !== (shop[k] || '')).map((k) => [k, form[k]]));
  const dirty = Object.keys(changes).length > 0;

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { data } = await api.patch('/shops/me', changes);
      setShop(data);
      setForm(toForm(data));
      setFormKey((k) => k + 1);
      setNotice('Shop details saved.');
      if (changes.name) await refreshMe(); // update the shop name in the menu
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <PageHeader title="Shop settings" />

        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
          <Info label="Shop ID" value={<Text style={{ fontWeight: '700', color: colors.text }}>{shop.shopCode}</Text>} />
          <Info label="Status" value={<Badge tone={shop.status === 'ACTIVE' ? 'green' : 'amber'}>{shop.status.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())}</Badge>} />
          <Info label="Staff" value={<Text style={{ fontWeight: '700', color: colors.text }}>{`${shop.staffCount.active} active`}</Text>} />
        </View>

        <Card title="Shop details">
          <View style={{ height: 12 }} />
          <InfoBox tone="success">{notice}</InfoBox>
          <ErrorBox>{error?.message}</ErrorBox>
          <Field label="Shop name" value={form.name} onChangeText={set('name')} error={error?.fields?.name} />
          <PhoneInput key={`phone-${formKey}`} label="Shop phone" kind="any" value={form.phone} onChangeText={set('phone')} error={error?.fields?.phone} />
          <Field label="Shop email" keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={set('email')} error={error?.fields?.email} />
          <Field label="Address" value={form.address} onChangeText={set('address')} error={error?.fields?.address} />
          <Field label="City" value={form.city} onChangeText={set('city')} error={error?.fields?.city} />
          <Field label="Business registration no." optional value={form.businessRegNo} onChangeText={set('businessRegNo')} error={error?.fields?.businessRegNo} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button
              title="Discard"
              variant="secondary"
              disabled={!dirty || busy}
              onPress={() => {
                setForm(toForm(shop));
                setFormKey((k) => k + 1);
              }}
              style={{ flex: 1 }}
            />
            <Button title="Save changes" busy={busy} disabled={!dirty} onPress={save} style={{ flex: 1 }} />
          </View>
        </Card>

        <Card title="Shop admin">
          <Text style={{ fontWeight: '600', color: colors.text, marginTop: 12 }}>{user?.fullName} (you)</Text>
          <Text style={[ui.hint, { marginBottom: 12 }]}>Hand the admin role to another staff member</Text>
          <Button title="Change shop admin" onPress={() => setChangingAdmin(true)} />
        </Card>
      </ScrollView>
      {changingAdmin && <ChangeAdminSheet onClose={() => setChangingAdmin(false)} />}
    </KeyboardAvoidingView>
  );
}

/**
 * Change shop admin: pick an active staff member, choose what you become afterwards
 * (front desk, technician, both, or leave the shop), and confirm with your password.
 */
function ChangeAdminSheet({ onClose }) {
  const { applySession } = useAuth();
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

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const chosen = staff?.find((m) => m.memberId === form.newAdminMemberId);
  const afterChoices = [...WORK_CHOICES, { value: 'LEAVE', label: 'Leave shop', text: 'You lose access to this shop', danger: true }];

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/shops/me/transfer-admin', form);
      setFlash({ adminChanged: data.newAdmin.fullName });
      onClose();
      // Without the admin role this screen is no longer offered: the app returns to the dashboard (or "no shop").
      await applySession(data);
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };

  return (
    <Sheet visible title="Change shop admin" onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      <Select
        label="New shop admin"
        value={form.newAdminMemberId}
        onChange={set('newAdminMemberId')}
        placeholder={staff ? 'Choose a staff member…' : 'Loading staff…'}
        options={(staff || []).map((m) => ({
          value: m.memberId,
          label: `${m.fullName} · ${rolesLabel(m.roles)}${m.mustChangePassword ? ' (must set own password first)' : ''}`,
          disabled: m.mustChangePassword,
        }))}
      />
      {staff && staff.length === 0 && <Text style={ui.hint}>Add the person as staff first, then make them admin.</Text>}
      {chosen && <Text style={ui.hint}>They keep their current work ({rolesLabel(chosen.roles)}) and become admin.</Text>}
      <View style={{ height: 14 }} />
      <ChoiceCards label="After the change, you will be" options={afterChoices} value={form.after} onChange={set('after')} />
      <Field label="Your password" secureTextEntry value={form.password} onChangeText={set('password')} error={error?.fields?.password} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button
          title={`Make ${chosen ? chosen.fullName.split(' ')[0] : 'them'} admin`}
          variant={form.after === 'LEAVE' ? 'danger' : 'primary'}
          busy={busy}
          disabled={!form.newAdminMemberId || !form.password}
          onPress={submit}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  );
}

function Info({ label, value }) {
  return (
    <View style={{ ...clay, flex: 1, borderRadius: 18, padding: 12 }}>
      <Text style={{ fontSize: 10, fontWeight: '600', letterSpacing: 0.8, color: '#94A3B8', marginBottom: 6 }}>{label.toUpperCase()}</Text>
      {value}
    </View>
  );
}
