/**
 * Ticket intake at the counter (FR-08 to FR-11, FR-16), the same as the web form.
 * Typing a known phone number fills in the customer; photos are uploaded right after the ticket is saved.
 */
import { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { api, readError } from '../lib/api';
import { MAX_PHOTOS, pickPhotos, uploadPhotos } from '../lib/photos';
import { DEVICE, PRIORITY, STATUS } from '../lib/tickets';
import { checkPhone, splitPhone } from '../lib/phone';
import { colors } from '../theme/colors';
import PhoneInput from '../components/PhoneInput';
import { Button, Card, Chips, ErrorBox, Field, PageHeader } from '../components/ui';

const EMPTY = {
  phone: '',
  fullName: '',
  email: '',
  category: 'PHONE',
  brand: '',
  model: '',
  serialImei: '',
  reportedIssue: '',
  intakeCondition: '',
  accessories: '',
  priority: 'NORMAL',
};

export default function NewTicketScreen({ navigation }) {
  const [form, setForm] = useState(EMPTY);
  const [known, setKnown] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const scroller = useRef(null);
  const set = (name) => (value) => setForm((f) => ({ ...f, [name]: value }));

  // Look up the customer once the phone number is complete and valid.
  useEffect(() => {
    const { country, digits } = splitPhone(form.phone);
    if (!form.phone || checkPhone(country, digits).state !== 'valid') {
      setKnown(null);
      return undefined;
    }
    let cancelled = false;
    api
      .get('/customers/lookup', { params: { phone: form.phone } })
      .then(({ data }) => {
        if (cancelled) return;
        setKnown(data);
        if (data.customer) setForm((f) => ({ ...f, fullName: data.customer.fullName, email: data.customer.email || '' }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [form.phone]);

  const addPhotos = async (from) => {
    setError(null);
    try {
      const picked = await pickPhotos(from, MAX_PHOTOS - photos.length);
      setPhotos((p) => [...p, ...picked]);
    } catch (err) {
      setError({ message: err.message, fields: {} });
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/tickets', {
        customer: { phone: form.phone, fullName: form.fullName, email: form.email },
        device: { category: form.category, brand: form.brand, model: form.model, serialImei: form.serialImei },
        reportedIssue: form.reportedIssue,
        intakeCondition: form.intakeCondition,
        accessories: form.accessories,
        priority: form.priority,
      });
      let photoWarning = null;
      if (photos.length) {
        try {
          await uploadPhotos(data.ticket.id, photos);
        } catch (err) {
          photoWarning = `The ticket was saved, but the photos were not: ${err.message} You can add them on the ticket page.`;
        }
      }
      navigation.replace('Receipt', { id: data.ticket.id, tracking: data.tracking, justCreated: true, photoWarning });
    } catch (err) {
      setError(readError(err));
      scroller.current?.scrollTo({ y: 0, animated: true });
      setBusy(false);
    }
  };

  const f = error?.fields || {};
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView ref={scroller} style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <PageHeader title="New repair ticket" description="Book a device in at the counter." />
        <ErrorBox>{error?.message}</ErrorBox>

        <Card title="Customer">
          <View style={{ height: 4 }} />
          <PhoneInput label="Customer's mobile number" value={form.phone} onChangeText={set('phone')} error={f['customer.phone']} />
          {known?.customer && (
            <View style={{ borderWidth: 1, borderColor: '#FFE7B3', backgroundColor: colors.brandSoft, borderRadius: 10, padding: 12, marginBottom: 14 }}>
              <Text style={{ fontWeight: '600', color: colors.text }}>
                Returning customer · {known.customer.ticketCount} previous repair{known.customer.ticketCount === 1 ? '' : 's'}
              </Text>
              {known.recentTickets.map((t) => (
                <Text key={t.id} style={{ color: '#475569', marginTop: 2 }}>
                  <Text style={{ fontFamily: 'monospace' }}>{t.publicRef}</Text> · {t.brand} {t.model} · {STATUS[t.status]?.label}
                </Text>
              ))}
            </View>
          )}
          {known && !known.customer && <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 14, marginTop: -1 }}>New customer details are saved with this ticket.</Text>}
          <Field label="Full name" value={form.fullName} onChangeText={set('fullName')} error={f['customer.fullName']} autoCapitalize="words" />
          <Field label="Email" optional value={form.email} onChangeText={set('email')} error={f['customer.email']} keyboardType="email-address" autoCapitalize="none" />
        </Card>

        <Card title="Device">
          <View style={{ height: 12 }} />
          <Chips label="Device type" options={Object.entries(DEVICE).map(([value, label]) => ({ value, label }))} value={form.category} onChange={set('category')} />
          {f['device.category'] ? <Text style={{ color: colors.danger, marginTop: -8, marginBottom: 10 }}>{f['device.category']}</Text> : null}
          <Field label="Brand" placeholder="e.g. Samsung" value={form.brand} onChangeText={set('brand')} error={f['device.brand']} />
          <Field label="Model" placeholder="e.g. Galaxy A54" value={form.model} onChangeText={set('model')} error={f['device.model']} />
          <Field label="Serial number / IMEI" optional hint="Phones: dial *#06# to show the IMEI." value={form.serialImei} onChangeText={set('serialImei')} error={f['device.serialImei']} autoCapitalize="characters" />
        </Card>

        <Card title="Problem and condition">
          <View style={{ height: 12 }} />
          <Field label="What is wrong? (customer's description)" multiline value={form.reportedIssue} onChangeText={set('reportedIssue')} error={f.reportedIssue} />
          <Field
            label="Condition at intake"
            optional
            multiline
            hint="Scratches, cracks, dents, missing screws: protects the shop and the customer."
            value={form.intakeCondition}
            onChangeText={set('intakeCondition')}
            error={f.intakeCondition}
          />
          <Field label="Accessories received" optional placeholder="e.g. Charger, case, SIM tray" value={form.accessories} onChangeText={set('accessories')} error={f.accessories} />
          <Chips label="Priority" options={Object.entries(PRIORITY).map(([value, p]) => ({ value, label: p.label }))} value={form.priority} onChange={set('priority')} />
        </Card>

        <Card title="Photos" subtitle={`Up to ${MAX_PHOTOS} photos of the device as received (JPEG, PNG or WebP, max 5 MB each).`}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: photos.length ? 10 : 0 }}>
            {photos.map((p, i) => (
              <View key={p.uri}>
                <Image source={{ uri: p.uri }} style={{ width: 96, height: 96, borderRadius: 10 }} accessibilityLabel={`Photo ${i + 1}`} />
                <Pressable
                  onPress={() => setPhotos((all) => all.filter((_, j) => j !== i))}
                  accessibilityLabel={`Remove photo ${i + 1}`}
                  hitSlop={6}
                  style={{ position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}
                >
                  <Text style={{ fontWeight: '700', color: '#334155', fontSize: 12 }}>✕</Text>
                </Pressable>
              </View>
            ))}
          </View>
          {photos.length < MAX_PHOTOS && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Button title="Take photo" variant="secondary" onPress={() => addPhotos('camera')} style={{ flex: 1 }} />
              <Button title="Add photos" variant="secondary" onPress={() => addPhotos('library')} style={{ flex: 1 }} />
            </View>
          )}
        </Card>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Cancel" variant="secondary" onPress={() => navigation.goBack()} style={{ flex: 1 }} />
          <Button title="Create ticket" busy={busy} onPress={submit} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
