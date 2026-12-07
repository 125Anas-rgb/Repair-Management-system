/** Dashboard: the same content as the web dashboard. */
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../auth/AuthContext';
import { api } from '../lib/api';
import { takeFlash } from '../lib/flash';
import { hasRole, rolesLabel } from '../lib/labels';
import { formatPhone } from '../lib/phone';
import { DEVICE, STATUS, formatDateTime } from '../lib/tickets';
import { colors } from '../theme/colors';
import { clay } from '../theme/clay';
import { Badge, Button, InfoBox } from '../components/ui';

export default function HomeScreen({ navigation }) {
  const { user, shop, roles, isAdmin } = useAuth();
  const canBook = hasRole(roles, 'FRONT_DESK');
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState(null);
  const [flash, setFlashState] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    await Promise.all([
      api.get('/tickets/stats').then(({ data }) => setStats(data)).catch(() => {}),
      api
        .get('/tickets', { params: { status: 'OPEN', pageSize: 5 } })
        .then(({ data }) => setRecent(data.items))
        .catch(() => {}),
    ]);
  }, []);

  // Reload whenever the dashboard comes back into view, and pick up a one-time message.
  useFocusEffect(
    useCallback(() => {
      const m = takeFlash();
      if (m) setFlashState(m);
      load();
    }, [load]),
  );

  let notice = null;
  if (flash?.welcome) notice = `${shop?.shopName} is registered. Your Shop ID is ${shop?.shopCode}. Add your staff next.`;
  else if (flash?.adminChanged) notice = `${flash.adminChanged} is now the shop admin.`;
  else if (typeof flash === 'string') notice = flash;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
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
      <InfoBox tone="success">{notice}</InfoBox>
      {flash?.welcome && isAdmin && <Button title="Add your staff" variant="secondary" onPress={() => navigation.navigate('Staff')} style={{ marginBottom: 12 }} />}

      <Text style={styles.hello}>Welcome back</Text>
      <Text style={styles.name}>{user?.fullName}</Text>

      <View style={styles.cards}>
        <InfoCard label="Shop" value={shop?.shopName || 'Not set'} hint={shop?.shopCode} />
        <InfoCard label="Your role" value={rolesLabel(roles)} hint={formatPhone(user?.phone)} />
        <InfoCard label="Shop status" value={shop?.shopStatus ? shop.shopStatus.replace(/_/g, ' ').toLowerCase() : '—'} capitalize />
      </View>

      {isAdmin && (
        <View style={{ gap: 10, marginTop: 4 }}>
          <QuickLink title="Manage staff" text="Manage your staff." onPress={() => navigation.navigate('Staff')} />
          <QuickLink title="Shop settings" text="Update your shop's details." onPress={() => navigation.navigate('ShopSettings')} />
        </View>
      )}

      <View style={styles.sectionRow}>
        <Text style={styles.section}>{canBook ? 'Repairs' : 'Your repairs'}</Text>
        {canBook && <Button title="New ticket" onPress={() => navigation.navigate('NewTicket')} style={{ minHeight: 40, paddingVertical: 8 }} />}
      </View>
      <View style={styles.stats}>
        <Stat label="Open" value={stats?.open} onPress={() => navigation.navigate('Tickets')} />
        <Stat label="Booked today" value={stats?.receivedToday} />
        <Stat label="Ready for pickup" value={stats?.byStatus?.READY_FOR_PICKUP ?? (stats ? 0 : undefined)} />
        <Stat label="All time" value={stats?.total} />
      </View>

      <View style={styles.list}>
        <View style={styles.listHead}>
          <Text style={{ fontWeight: '600', color: colors.text }}>Latest open tickets</Text>
          <Pressable onPress={() => navigation.navigate('Tickets')} accessibilityRole="link">
            <Text style={{ color: colors.brandDark, fontWeight: '600' }}>All tickets →</Text>
          </Pressable>
        </View>
        {recent && recent.length === 0 && (
          <Text style={{ padding: 24, textAlign: 'center', color: colors.muted }}>
            {canBook ? 'No open tickets yet.' : isAdmin ? 'No ongoing repairs in your shop right now.' : 'No tickets are assigned to you yet.'}
          </Text>
        )}
        {recent?.map((t, i) => (
          <Pressable
            key={t.id}
            onPress={() => navigation.navigate('Ticket', { id: t.id })}
            style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }, pressed && { backgroundColor: '#F8FAFC' }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text }}>
                <Text style={{ fontWeight: '700', fontFamily: mono }}>{t.publicRef}</Text> · {t.customer.fullName}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>
                {DEVICE[t.deviceCategory]}: {t.brand} {t.model} · {formatDateTime(t.createdAt)}
              </Text>
            </View>
            <Badge tone={STATUS[t.status]?.tone}>{STATUS[t.status]?.label}</Badge>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const mono = 'monospace';

function InfoCard({ label, value, hint, capitalize }) {
  return (
    <View style={styles.infoCard}>
      <Text style={styles.infoLabel}>{label.toUpperCase()}</Text>
      <Text style={[styles.infoValue, capitalize && { textTransform: 'capitalize' }]}>{value}</Text>
      {hint ? <Text style={styles.infoHint}>{hint}</Text> : null}
    </View>
  );
}

function Stat({ label, value, onPress }) {
  const body = (
    <>
      <Text style={styles.cardLabel}>{label.toUpperCase()}</Text>
      <Text style={{ fontSize: 28, fontWeight: '700', color: colors.accent, marginTop: 6 }}>{value ?? '–'}</Text>
    </>
  );
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.stat, pressed && { borderColor: colors.brand }]} accessibilityRole="button">
      {body}
    </Pressable>
  ) : (
    <View style={styles.stat}>{body}</View>
  );
}

function QuickLink({ title, text, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, { marginBottom: 0 }, pressed && { borderColor: colors.brand, backgroundColor: colors.brandSoft }]} accessibilityRole="link">
      <Text style={{ fontWeight: '700', color: colors.text, fontSize: 15 }}>{title} →</Text>
      <Text style={styles.cardHint}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hello: { color: colors.muted, fontSize: 14 },
  name: { fontSize: 24, fontWeight: '700', color: colors.text, marginBottom: 16 },
  cards: { gap: 10, marginBottom: 6 },
  // Big boxes use the clay look (soft, puffy, white), like the web app.
  card: { ...clay, padding: 16, marginBottom: 4 },
  cardLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.8, color: colors.label },
  // Shop, Your role, Shop status: clay boxes with an orange stripe on the left
  infoCard: { ...clay, borderLeftWidth: 4, borderLeftColor: colors.brand, padding: 16, marginBottom: 4 },
  infoLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: colors.label },
  infoValue: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 6 },
  infoHint: { fontSize: 13, color: colors.label, marginTop: 2 },
  cardValue: { fontSize: 17, fontWeight: '600', color: colors.text, marginTop: 6 },
  cardHint: { fontSize: 13, color: colors.muted, marginTop: 2 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 10 },
  section: { fontSize: 18, fontWeight: '700', color: colors.text },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { ...clay, flexBasis: '47%', flexGrow: 1, padding: 14 },
  list: { ...clay, marginTop: 16 },
  listHead: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.divider },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
});
