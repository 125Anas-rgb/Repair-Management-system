/**
 * Printable intake receipt with the customer's QR tracking code, the same as the web receipt page.
 * "Print receipt" opens the phone's print screen, which can also save a PDF or share it.
 * "Create QR code" only appears when there is no active link.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, View } from 'react-native';
import * as Print from 'expo-print';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { notify } from '../lib/confirm';
import { formatPhone } from '../lib/phone';
import { DEVICE, PRIORITY, formatDateTime } from '../lib/tickets';
import { colors } from '../theme/colors';
import { clay } from '../theme/clay';
import { Button, ErrorBox, InfoBox, LinkText } from '../components/ui';

export default function ReceiptScreen({ route, navigation }) {
  const { id, justCreated, photoWarning } = route.params;
  const { roles } = useAuth();
  const canReissue = roles.includes('FRONT_DESK');
  const [ticket, setTicket] = useState(null);
  const [shop, setShop] = useState(null);
  const [tracking, setTracking] = useState(route.params.tracking || null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const hasQr = Boolean(route.params.tracking);
    Promise.all([api.get(`/tickets/${id}`), api.get('/shops/me'), hasQr ? null : api.get(`/tickets/${id}/tracking-link`)])
      .then(([t, s, link]) => {
        setTicket(t.data);
        setShop(s.data);
        if (link) setTracking(link.data.tracking);
      })
      .catch((err) => setError(readError(err).message));
  }, [id, route.params.tracking]);

  const newQr = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/tickets/${id}/tracking-link`);
      setTracking(data);
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const print = async () => {
    try {
      await Print.printAsync({ html: receiptHtml(ticket, shop, tracking) });
    } catch (err) {
      // Closing the print screen without printing is not an error worth showing.
      if (!/cancel/i.test(String(err?.message))) notify('Could not print', err.message);
    }
  };

  if (error) {
    return (
      <View style={{ flex: 1, padding: 16, backgroundColor: colors.bg }}>
        <ErrorBox>{error}</ErrorBox>
      </View>
    );
  }
  if (!ticket || !shop) return <ActivityIndicator color={colors.brand} style={{ marginTop: 40 }} />;

  const rows = [
    ['Customer', ticket.customer.fullName],
    ['Phone', formatPhone(ticket.customer.phone)],
    ['Device', `${DEVICE[ticket.deviceCategory]}: ${ticket.brand} ${ticket.model}`],
    ...(ticket.serialImei ? [['Serial / IMEI', ticket.serialImei]] : []),
    ['Problem', ticket.reportedIssue],
    ...(ticket.intakeCondition ? [['Condition', ticket.intakeCondition]] : []),
    ['Accessories', ticket.accessories || 'None'],
    ['Priority', PRIORITY[ticket.priority]?.label],
    ['Received by', ticket.createdBy?.fullName],
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      {justCreated && <InfoBox tone="success">{`Ticket ${ticket.publicRef} created. Print this receipt and give it to the customer.`}</InfoBox>}
      <ErrorBox>{photoWarning}</ErrorBox>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
        <LinkText onPress={() => (justCreated ? navigation.replace('Ticket', { id }) : navigation.goBack())} style={{ color: '#475569' }}>
          ← Back to ticket
        </LinkText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {!tracking && canReissue && <Button title="Create QR code" variant="secondary" busy={busy} onPress={newQr} />}
          <Button title="Print receipt" onPress={print} />
        </View>
      </View>
      {!tracking && <Text style={{ color: colors.muted, marginBottom: 12 }}>This ticket has no active QR code (it expired or was never made). Create one before printing.</Text>}

      <View style={{ ...clay, padding: 18 }}>
        <View style={{ borderBottomWidth: 1, borderBottomColor: colors.cardBorder, paddingBottom: 14 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{shop.name}</Text>
          <Text style={{ color: '#475569' }}>
            {shop.address}, {shop.city}
          </Text>
          <Text style={{ color: '#475569' }}>
            {formatPhone(shop.phone)} · {shop.email}
          </Text>
          <Text style={{ marginTop: 12, fontSize: 11, letterSpacing: 0.8, color: colors.muted }}>REPAIR TICKET</Text>
          <Text style={{ fontSize: 22, fontWeight: '800', fontFamily: 'monospace', color: colors.text }}>{ticket.publicRef}</Text>
          <Text style={{ color: '#475569' }}>{formatDateTime(ticket.createdAt)}</Text>
        </View>

        <View style={{ paddingVertical: 14, gap: 8 }}>
          {rows.map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', gap: 12 }}>
              <Text style={{ width: 100, color: colors.muted }}>{k}</Text>
              <Text style={{ flex: 1, color: colors.text, fontWeight: k === 'Customer' ? '600' : '400' }}>{v}</Text>
            </View>
          ))}
        </View>

        <View style={{ alignItems: 'center', paddingVertical: 8 }}>
          {tracking ? (
            <>
              <Image source={{ uri: tracking.qrDataUrl }} style={{ width: 170, height: 170 }} accessibilityLabel="QR code to track this repair" />
              <Text style={{ color: '#475569', fontSize: 12, marginTop: 6, textAlign: 'center' }}>Scan to follow your repair. No account needed.</Text>
            </>
          ) : (
            <View style={{ width: 170, height: 170, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: colors.muted, fontSize: 12 }}>No QR code yet</Text>
            </View>
          )}
        </View>

        <View style={{ borderTopWidth: 1, borderTopColor: colors.cardBorder, paddingTop: 14, marginTop: 8 }}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            Keep this receipt. Quote reference <Text style={{ fontWeight: '700', color: '#334155' }}>{ticket.publicRef}</Text> when you call the shop. The
            device is collected only against this receipt or the customer's ID.
          </Text>
          <View style={{ flexDirection: 'row', gap: 24, marginTop: 36 }}>
            <Text style={{ flex: 1, borderTopWidth: 1, borderTopColor: '#94A3B8', paddingTop: 4, fontSize: 12, color: colors.muted }}>Customer signature</Text>
            <Text style={{ flex: 1, borderTopWidth: 1, borderTopColor: '#94A3B8', paddingTop: 4, fontSize: 12, color: colors.muted }}>Shop signature</Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The same receipt as a printable page (A4, black on white). */
function receiptHtml(t, shop, tracking) {
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family:-apple-system,Roboto,Arial,sans-serif;color:#0f172a;margin:32px;font-size:13px}
    header{display:flex;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:16px}
    h1{font-size:20px;margin:0} .muted{color:#475569;margin:2px 0} .ref{font-family:monospace;font-size:24px;font-weight:800;margin:2px 0}
    .small{font-size:10px;letter-spacing:1px;color:#64748b;text-transform:uppercase}
    main{display:flex;gap:24px;padding:20px 0} table{border-collapse:collapse;flex:1} th{text-align:left;color:#64748b;font-weight:400;width:120px;vertical-align:top;padding:3px 12px 3px 0} td{padding:3px 0;white-space:pre-line}
    .qr{text-align:center;width:170px} .qr img{width:160px;height:160px} footer{border-top:1px solid #e2e8f0;padding-top:16px;font-size:11px;color:#64748b}
    .sign{display:flex;gap:40px;margin-top:48px} .sign p{flex:1;border-top:1px solid #94a3b8;padding-top:4px}
  </style></head><body>
  <header><div><h1>${esc(shop.name)}</h1><p class="muted">${esc(shop.address)}, ${esc(shop.city)}</p><p class="muted">${esc(formatPhone(shop.phone))} · ${esc(shop.email)}</p></div>
  <div style="text-align:right"><p class="small">Repair ticket</p><p class="ref">${esc(t.publicRef)}</p><p class="muted">${esc(formatDateTime(t.createdAt))}</p></div></header>
  <main><table>
    ${row('Customer', t.customer.fullName)}${row('Phone', formatPhone(t.customer.phone))}${row('Device', `${DEVICE[t.deviceCategory]}: ${t.brand} ${t.model}`)}
    ${t.serialImei ? row('Serial / IMEI', t.serialImei) : ''}${row('Problem', t.reportedIssue)}${t.intakeCondition ? row('Condition', t.intakeCondition) : ''}
    ${row('Accessories', t.accessories || 'None')}${row('Priority', PRIORITY[t.priority]?.label)}${row('Received by', t.createdBy?.fullName)}
  </table>
  <div class="qr">${tracking ? `<img src="${tracking.qrDataUrl}" alt="QR code"><p>Scan to follow your repair. No account needed.</p>` : ''}</div></main>
  <footer><p>Keep this receipt. Quote reference <strong>${esc(t.publicRef)}</strong> when you call the shop. The device is collected only against this receipt or the customer's ID.</p>
  <div class="sign"><p>Customer signature</p><p>Shop signature</p></div></footer>
  </body></html>`;
}
