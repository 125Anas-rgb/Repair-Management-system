/** Ticket list with search and filters (FR-13), the same as the web page. Technicians only see tickets assigned to them. */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { hasRole } from '../lib/labels';
import { formatPhone } from '../lib/phone';
import { DEVICE, PRIORITY, STATUS, STATUS_FILTERS, formatDateTime } from '../lib/tickets';
import { colors } from '../theme/colors';
import { clay } from '../theme/clay';
import { Badge, Button, ErrorBox, InfoBox, PageHeader, Select, styles as ui } from '../components/ui';

const PAGE_SIZE = 20;

export default function TicketsScreen({ navigation, route }) {
  const { roles } = useAuth();
  const canBook = hasRole(roles, 'FRONT_DESK');
  const seesAll = canBook || hasRole(roles, 'SHOP_ADMIN');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('OPEN');
  const [priority, setPriority] = useState('');
  const [technician, setTechnician] = useState('');
  const [technicians, setTechnicians] = useState([]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const notice = route.params?.notice; // e.g. after declining a job
  // The green message disappears by itself after a few seconds.
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => navigation.setParams({ notice: undefined }), 6000);
    return () => clearTimeout(t);
  }, [notice, navigation]);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!canBook) return;
    api
      .get('/tickets/technicians')
      .then(({ data: d }) => setTechnicians(d.items))
      .catch(() => setTechnicians([]));
  }, [canBook]);

  const load = useCallback(async () => {
    const params = { page, pageSize: PAGE_SIZE };
    if (technician) params.technician = technician;
    if (search) params.q = search;
    if (status) params.status = status;
    if (priority) params.priority = priority;
    try {
      const { data: d } = await api.get('/tickets', { params });
      setData(d);
      setError(null);
    } catch (err) {
      setError(readError(err).message);
    }
  }, [search, status, priority, technician, page]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const filtered = search || status !== 'OPEN' || priority || technician;
  const change = (setter) => (v) => {
    setter(v);
    setPage(1);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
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
      <PageHeader
        title="Tickets"
        description={canBook ? 'Every repair booked in your shop.' : seesAll ? 'Every repair in your shop.' : 'Repairs assigned to you.'}
      >
        {canBook && <Button title="New ticket" onPress={() => navigation.navigate('NewTicket')} style={{ marginTop: 12 }} />}
      </PageHeader>

      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Search reference, customer name or phone, brand, model, IMEI"
        placeholderTextColor="#94A3B8"
        style={[ui.input, { marginBottom: 10 }]}
        accessibilityLabel="Search tickets"
        autoCapitalize="none"
        returnKeyType="search"
      />
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
        <Select style={{ flex: 1 }} value={status} onChange={change(setStatus)} options={STATUS_FILTERS} placeholder="Filter by status" />
        <Select
          style={{ flex: 1 }}
          value={priority}
          onChange={change(setPriority)}
          options={[{ value: '', label: 'Any priority' }, ...Object.entries(PRIORITY).map(([value, p]) => ({ value, label: p.label }))]}
          placeholder="Filter by priority"
        />
      </View>
      {canBook && (
        <Select
          style={{ marginBottom: 10 }}
          value={technician}
          onChange={change(setTechnician)}
          options={[{ value: '', label: 'Any technician' }, { value: 'none', label: 'Not assigned' }, ...technicians.map((t) => ({ value: t.id, label: t.fullName }))]}
          placeholder="Filter by technician"
        />
      )}

      <InfoBox tone="success">{notice}</InfoBox>
      <ErrorBox>{error}</ErrorBox>

      {/* Each ticket is its own clay card, with space in between (like the cards on a ticket) */}
      <View style={{ gap: 14 }}>
        {!data && !error && <ActivityIndicator color={colors.brand} style={{ margin: 24 }} />}
        {data?.items.length === 0 && (
          <Text style={[clay, { padding: 28, textAlign: 'center', color: colors.muted }]}>
            {filtered ? 'No tickets match these filters.' : canBook ? 'No open tickets.' : seesAll ? 'No ongoing repairs in your shop right now.' : 'No tickets are assigned to you yet.'}
          </Text>
        )}
        {data?.items.map((t) => (
          <Pressable
            key={t.id}
            onPress={() => navigation.navigate('Ticket', { id: t.id })}
            style={({ pressed }) => [clay, { padding: 16 }, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontWeight: '700', color: colors.text, fontFamily: 'monospace', fontSize: 15 }}>
                {t.publicRef}
                {t.photoCount > 0 ? <Text style={{ fontFamily: undefined, fontWeight: '400', color: '#94A3B8', fontSize: 12 }}>{`  ${t.photoCount} photo${t.photoCount > 1 ? 's' : ''}`}</Text> : null}
              </Text>
              <Badge tone={PRIORITY[t.priority]?.tone}>{PRIORITY[t.priority]?.label}</Badge>
            </View>
            <Text style={{ color: colors.text, marginTop: 4, fontWeight: '600' }}>
              {t.customer.fullName} <Text style={{ color: colors.muted, fontWeight: '400', fontSize: 13 }}>{formatPhone(t.customer.phone)}</Text>
            </Text>
            <Text style={{ color: colors.text }}>
              {t.brand} {t.model} <Text style={{ color: colors.muted, fontSize: 13 }}>· {DEVICE[t.deviceCategory]}</Text>
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, alignItems: 'center' }}>
              <Badge tone={STATUS[t.status]?.tone}>{STATUS[t.status]?.label}</Badge>
              {t.customerWaiting && <Badge tone="amber">Customer replied</Badge>}
              <Text style={{ color: t.assignedTechnician ? colors.text : '#94A3B8', fontSize: 13 }}>{t.assignedTechnician?.fullName || 'Not assigned'}</Text>
              {t.assignmentStatus === 'PENDING' && <Badge tone="amber">{canBook ? 'Not accepted yet' : 'New job'}</Badge>}
            </View>
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: 6 }}>Booked {formatDateTime(t.createdAt)}</Text>
          </Pressable>
        ))}
      </View>

      {data && data.total > PAGE_SIZE && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, gap: 8 }}>
          <Text style={{ color: colors.muted, flexShrink: 1 }}>
            {data.total} tickets · page {page} of {pages}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Previous" variant="secondary" disabled={page <= 1} onPress={() => setPage(page - 1)} />
            <Button title="Next" variant="secondary" disabled={page >= pages} onPress={() => setPage(page + 1)} />
          </View>
        </View>
      )}
    </ScrollView>
  );
}
