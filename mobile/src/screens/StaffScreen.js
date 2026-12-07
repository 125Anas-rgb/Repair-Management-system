/**
 * Staff management for shop admins (FR-06, FR-07, FR-69, FR-70), the same as the web page:
 * list, add, edit, set work roles (front desk, technician or both), deactivate or reactivate,
 * set a temporary password. The shop's single admin is changed in Shop settings.
 */
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, readError } from '../lib/api';
import { ROLE_FILTERS, ROLE_LABEL, WORK_CHOICES, choiceToRoles, rolesToChoice } from '../lib/labels';
import { formatPhone } from '../lib/phone';
import { formatDateTime } from '../lib/tickets';
import { colors } from '../theme/colors';
import { clay } from '../theme/clay';
import PhoneInput from '../components/PhoneInput';
import { Badge, Button, Check, ChoiceCards, ErrorBox, Field, InfoBox, PageHeader, Select, Sheet, styles as ui } from '../components/ui';

const STATUS_TABS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Deactivated' },
  { value: 'all', label: 'All' },
];

const ROLE_TONE = { SHOP_ADMIN: 'teal', FRONT_DESK: 'amber', TECHNICIAN: 'slate' };

export default function StaffScreen() {
  const [staff, setStaff] = useState([]);
  const [status, setStatus] = useState('active');
  const [role, setRole] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState(null); // { type: 'add' | 'edit' | 'password' | 'toggle', member? }
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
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

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      load();
    }, [load]),
  );

  const done = (message) => {
    setModal(null);
    setNotice(message);
    load();
  };

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.bg }}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.brand}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <PageHeader title="Staff" description="Manage your shop staff">
          <Button title="Add staff" onPress={() => setModal({ type: 'add' })} style={{ marginTop: 12 }} />
        </PageHeader>

        <InfoBox tone="success">{notice}</InfoBox>
        <ErrorBox>{error}</ErrorBox>

        <View style={{ flexDirection: 'row', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 10, padding: 3, marginBottom: 10 }}>
          {STATUS_TABS.map((t) => (
            <Pressable
              key={t.value}
              onPress={() => setStatus(t.value)}
              accessibilityRole="tab"
              accessibilityState={{ selected: status === t.value }}
              style={{ flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', backgroundColor: status === t.value ? colors.brandSoft : 'transparent' }}
            >
              <Text style={{ fontWeight: '600', color: status === t.value ? '#9A5B00' : '#475569' }}>{t.label}</Text>
            </Pressable>
          ))}
        </View>
        <Select value={role} onChange={setRole} options={ROLE_FILTERS} placeholder="Filter by role" style={{ marginBottom: 12 }} />

        {/* Each person is their own clay card, with space in between */}
        <View style={{ gap: 14 }}>
          {loading && <ActivityIndicator color={colors.brand} style={{ margin: 24 }} />}
          {!loading && staff.length === 0 && <Text style={[clay, { padding: 24, textAlign: 'center', color: colors.muted }]}>No staff match this filter.</Text>}
          {!loading &&
            staff.map((m) => (
              <View key={m.memberId} style={[clay, { padding: 16 }, !m.isActive && { backgroundColor: '#F8F5EF' }]}>
                <Text style={{ fontWeight: '600', color: m.isActive ? colors.text : colors.muted, fontSize: 15 }}>
                  {m.fullName}
                  {m.isYou ? <Text style={{ fontWeight: '400', color: colors.muted, fontSize: 12 }}> (you)</Text> : null}
                </Text>
                <Text style={ui.hint}>{m.email || 'No email'}</Text>
                <Text style={{ color: '#334155', marginTop: 2 }}>{formatPhone(m.phone)}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, alignItems: 'center' }}>
                  {m.roles.map((r) => (
                    <Badge key={r} tone={ROLE_TONE[r]}>
                      {ROLE_LABEL[r]}
                    </Badge>
                  ))}
                  {m.isActive ? <Badge tone="green">Active</Badge> : <Badge>Deactivated</Badge>}
                  {m.mustChangePassword && m.isActive && <Text style={{ color: '#B45309', fontSize: 12 }}>Temporary password</Text>}
                </View>
                <Text style={[ui.hint, { marginTop: 6 }]}>Last sign-in: {m.lastLoginAt ? formatDateTime(m.lastLoginAt) : 'Never'}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                  <Button title="Edit" variant="secondary" onPress={() => setModal({ type: 'edit', member: m })} style={small} />
                  {!m.isYou && !m.isAdmin && (
                    <>
                      <Button title="Password" variant="secondary" onPress={() => setModal({ type: 'password', member: m })} style={small} />
                      <Button
                        title={m.isActive ? 'Deactivate' : 'Reactivate'}
                        variant={m.isActive ? 'ghostDanger' : 'secondary'}
                        onPress={() => setModal({ type: 'toggle', member: m })}
                        style={small}
                      />
                    </>
                  )}
                </View>
              </View>
            ))}
        </View>
      </ScrollView>

      {modal?.type === 'add' && <StaffForm onClose={() => setModal(null)} onDone={done} />}
      {modal?.type === 'edit' && <StaffForm member={modal.member} onClose={() => setModal(null)} onDone={done} />}
      {modal?.type === 'password' && <PasswordSheet member={modal.member} onClose={() => setModal(null)} onDone={done} />}
      {modal?.type === 'toggle' && <ToggleSheet member={modal.member} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}

const small = { minHeight: 38, paddingVertical: 7, paddingHorizontal: 14 };

/** Add a new staff member, or edit an existing one when `member` is given. */
function StaffForm({ member, onClose, onDone }) {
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
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const roles = editingAdmin ? [...(form.adminDesk ? ['FRONT_DESK'] : []), ...(form.adminTech ? ['TECHNICIAN'] : [])] : choiceToRoles(form.work);

  const submit = async () => {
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
      setBusy(false);
    }
  };

  return (
    <Sheet visible title={editing ? 'Edit staff member' : 'Add staff member'} onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      <Field label="Full name" autoCapitalize="words" value={form.fullName} onChangeText={set('fullName')} error={error?.fields?.fullName} />
      <PhoneInput key={member?.memberId || 'new'} label="Mobile number" value={form.phone} onChangeText={set('phone')} error={error?.fields?.phone} />
      <Field label="Email" optional keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={set('email')} error={error?.fields?.email} />

      {editingAdmin ? (
        <View style={{ borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 10, padding: 12, marginBottom: 14, backgroundColor: colors.white }}>
          <Text style={[ui.label, { marginBottom: 4 }]}>Role</Text>
          <Text style={{ color: '#475569', marginBottom: 12 }}>
            <Text style={{ fontWeight: '600' }}>Shop admin.</Text> Manages staff and shop , what else it does:
          </Text>
          <Check checked={form.adminDesk} onChange={set('adminDesk')} title="Also works front desk" text="Books tickets, talks to customers, hands devices back." />
          <Check checked={form.adminTech} onChange={set('adminTech')} title="Also works as technician" text="Can be assigned repairs." />
          <Text style={ui.hint}>To hand the admin role to someone else, use Shop settings → Change shop admin.</Text>
        </View>
      ) : (
        <ChoiceCards label="Works as" options={WORK_CHOICES} value={form.work} onChange={set('work')} error={error?.fields?.roles} />
      )}

      {!editing && (
        <Field
          label="Temporary password"
          autoCapitalize="none"
          autoCorrect={false}
          hint="At least 8 characters with a letter and a number. They change it at first sign-in."
          value={form.password}
          onChangeText={set('password')}
          error={error?.fields?.password}
        />
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title={editing ? 'Save changes' : 'Add staff'} busy={busy} onPress={submit} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

function PasswordSheet({ member, onClose, onDone }) {
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post(`/staff/${member.memberId}/reset-password`, { newPassword });
      onDone(data.message);
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={`Set temporary password for ${member.fullName}`} onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      <Text style={{ color: '#475569', marginBottom: 14 }}>They will be signed out everywhere and must choose a new password at next sign-in.</Text>
      <Field label="Temporary password" autoCapitalize="none" autoCorrect={false} value={newPassword} onChangeText={setNewPassword} error={error?.fields?.newPassword} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title="Set password" busy={busy} onPress={submit} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

function ToggleSheet({ member, onClose, onDone }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const deactivating = member.isActive;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/staff/${member.memberId}`, { isActive: !deactivating });
      onDone(`${member.fullName} was ${deactivating ? 'deactivated' : 'reactivated'}.`);
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={deactivating ? `Deactivate ${member.fullName}?` : `Reactivate ${member.fullName}?`} onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      <Text style={{ color: '#475569', marginBottom: 16 }}>
        {deactivating
          ? 'They are signed out of this shop immediately and cannot sign in until reactivated. Their past work stays in the records.'
          : 'They can sign in again with their existing password.'}
      </Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title={deactivating ? 'Deactivate' : 'Reactivate'} variant={deactivating ? 'danger' : 'primary'} busy={busy} onPress={submit} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}
