/**
 * One ticket: intake details, photos, repair progress, technician, notes and history
 * (FR-13 to FR-15, FR-25 to FR-33), the same sections and buttons as the web page.
 * The buttons shown come from ticket.actions, worked out by the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { confirm, notify } from '../lib/confirm';
import { hasRole } from '../lib/labels';
import { formatPhone } from '../lib/phone';
import { MAX_PER_TICKET, MAX_PHOTOS, pickPhotos, uploadPhotos } from '../lib/photos';
import { APPROVAL_STATUS, DEVICE, NOTE_KIND, PRIORITY, STATUS, formatDate, formatDateTime, formatMinutes, formatRs, stepInfo } from '../lib/tickets';
import { colors } from '../theme/colors';
import AuthImage from '../components/AuthImage';
import { Badge, Button, Card, Chips, ErrorBox, Field, InfoBox, LinkText, Row, styles as ui } from '../components/ui';
import { AssignSheet, CloseSheet, DeclineJobSheet, EditSheet, StepSheet } from '../components/TicketSheets';

export default function TicketScreen({ route, navigation }) {
  const { id } = route.params;
  const { roles } = useAuth();
  const canManage = hasRole(roles, 'FRONT_DESK');
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(route.params.notice || null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState(null); // { kind, step? }
  const [viewing, setViewing] = useState(null); // photo shown large
  const version = useRef(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/tickets/${id}`);
      // Something changed since the last load (e.g. the customer approved): the old green message is out of date.
      if (version.current !== null && data.version !== version.current) setNotice(null);
      version.current = data.version;
      setTicket(data);
      setError(null);
      navigation.setOptions({ title: data.publicRef });
    } catch (err) {
      setError(readError(err).message);
    }
  }, [id, navigation]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // A green message disappears by itself after a few seconds.
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  // While the customer is being asked something, check now and then for their answer.
  useEffect(() => {
    if (ticket?.approval?.status !== 'PENDING') return undefined;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [ticket?.approval?.status, load]);

  const done = (message, opts = {}) => {
    setSheet(null);
    if (opts.leave) {
      navigation.popTo('Tickets', { notice: message });
      return;
    }
    // Reload first, then show the message for this change (reloading clears older messages).
    load().then(() => {
      if (message) setNotice(message);
    });
  };

  if (!ticket) {
    return (
      <View style={{ flex: 1, padding: 24, backgroundColor: colors.bg }}>
        {error ? (
          <>
            <ErrorBox>{error}</ErrorBox>
            <LinkText onPress={() => navigation.popTo('Tickets')}>← Back to tickets</LinkText>
          </>
        ) : (
          <ActivityIndicator color={colors.brand} style={{ marginTop: 40 }} />
        )}
      </View>
    );
  }

  const a = ticket.actions;
  const showHeaderButtons = canManage || a.canAdminClose;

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
              setNotice(null);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        {/* Header: reference, status, priority, who booked it */}
        <View style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, fontFamily: 'monospace' }}>{ticket.publicRef}</Text>
            <Badge tone={STATUS[ticket.status]?.tone}>{STATUS[ticket.status]?.label}</Badge>
            <Badge tone={PRIORITY[ticket.priority]?.tone}>{PRIORITY[ticket.priority]?.label}</Badge>
          </View>
          <Text style={{ color: colors.muted, marginTop: 4 }}>
            {ticket.brand} {ticket.model} · booked {formatDateTime(ticket.createdAt)} by {ticket.createdBy?.fullName}
          </Text>
          {showHeaderButtons && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
              {canManage && <Button title="Receipt & QR" variant="secondary" onPress={() => navigation.navigate('Receipt', { id: ticket.id })} />}
              {a.canEdit && <Button title="Edit" variant="secondary" onPress={() => setSheet({ kind: 'edit' })} />}
              {a.canCancel && <Button title="Cancel ticket" variant="danger" onPress={() => setSheet({ kind: 'cancel' })} />}
              {a.canAdminClose && !a.canCancel && <Button title="Close ticket" variant="danger" onPress={() => setSheet({ kind: 'adminClose' })} />}
            </View>
          )}
        </View>

        <InfoBox tone="success">{notice}</InfoBox>
        <ErrorBox>{error}</ErrorBox>
        {ticket.status === 'CANCELLED' && <InfoBox>Cancelled: {ticket.cancelReason}</InfoBox>}
        {ticket.status === 'UNREPAIRABLE' && <InfoBox>Unrepairable: {ticket.statusHistory.at(-1)?.reason}</InfoBox>}

        <NextStep ticket={ticket} onStep={(step) => setSheet({ kind: 'step', step })} onDecline={() => setSheet({ kind: 'decline' })} onDone={done} />
        <ApprovalCard ticket={ticket} onDone={done} />

        <Card title="Device and problem">
          <View style={{ height: 10 }} />
          <Row label="Device" value={`${DEVICE[ticket.deviceCategory]}: ${ticket.brand} ${ticket.model}`} />
          <Row label="Serial / IMEI" value={ticket.serialImei} />
          <Row label="Problem reported" value={ticket.reportedIssue} />
          <Row label="Condition at intake" value={ticket.intakeCondition || 'Not noted'} />
          <Row label="Accessories" value={ticket.accessories || 'None'} />
          <Row label="Priority" value={PRIORITY[ticket.priority]?.label} />
          <Row label="Technician" value={ticket.assignedTechnician?.fullName || 'Not assigned yet'} />
          <Row label="Last updated" value={formatDateTime(ticket.updatedAt)} />
        </Card>

        <Photos ticket={ticket} canManage={canManage} onView={setViewing} onDone={done} />
        <QualityChecks ticket={ticket} />
        <Notes ticket={ticket} onDone={done} />

        <Card title="Customer">
          <Text style={[ui.rowValue, { fontWeight: '600', marginTop: 8 }]}>{ticket.customer.fullName}</Text>
          <Text style={{ color: '#475569' }}>{formatPhone(ticket.customer.phone)}</Text>
          {ticket.customer.email ? <Text style={{ color: '#475569' }}>{ticket.customer.email}</Text> : null}
        </Card>

        <Technician ticket={ticket} onAssign={() => setSheet({ kind: 'assign' })} />
        <Tracking ticket={ticket} canManage={canManage} onReceipt={() => navigation.navigate('Receipt', { id: ticket.id })} />

        <Card title="Ticket history">
          <View style={{ borderLeftWidth: 1, borderLeftColor: colors.cardBorder, marginLeft: 6, marginTop: 12, paddingLeft: 16 }}>
            {ticket.statusHistory.map((h) => (
              <View key={h.id} style={{ marginBottom: 16 }}>
                <View style={{ position: 'absolute', left: -23, top: 4, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.brand, borderWidth: 2, borderColor: colors.white }} />
                <Text style={{ fontWeight: '600', color: colors.text }}>{STATUS[h.toStatus]?.label}</Text>
                {h.reason ? <Text style={{ color: '#475569' }}>{h.reason}</Text> : null}
                <Text style={ui.hint}>
                  {formatDateTime(h.createdAt)} · {h.actor?.fullName || 'Customer (tracking page)'}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      </ScrollView>

      {sheet?.kind === 'step' && <StepSheet ticket={ticket} step={sheet.step} onClose={() => setSheet(null)} onDone={done} onReload={() => done(null)} />}
      {sheet?.kind === 'decline' && <DeclineJobSheet ticket={ticket} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === 'assign' && <AssignSheet ticket={ticket} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === 'edit' && <EditSheet ticket={ticket} onClose={() => setSheet(null)} onDone={done} onReload={() => done(null)} />}
      {sheet?.kind === 'cancel' && <CloseSheet ticket={ticket} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === 'adminClose' && <CloseSheet ticket={ticket} asAdmin onClose={() => setSheet(null)} onDone={done} />}
      {viewing && <PhotoViewer ticket={ticket} photo={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

/** "What happens next" for this ticket: one button per step this user may take. */
function NextStep({ ticket, onStep, onDecline, onDone }) {
  const a = ticket.actions;
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const post = async (key, path, body, message) => {
    setBusy(key);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/${path}`, { ...body, version: ticket.version });
      setBusy(null);
      onDone(message);
    } catch (err) {
      setError(readError(err).message);
      setBusy(null);
    }
  };

  const recordReturn = async () => {
    if (await confirm('Device collected?', 'Confirm the customer has collected the device?', 'Confirm')) {
      post('return', 'return', {}, 'Device return recorded.');
    }
  };

  const tech = ticket.assignedTechnician?.fullName;
  const request = ticket.approval?.status === 'PENDING' ? ticket.approval : null;
  let summary = null;
  if (a.canRespondToAssignment) {
    summary = 'This job was assigned to you. Accept it to start, or decline it with a reason so the front desk can give it to someone else.';
  } else if (ticket.deviceReturnedAt) {
    summary = `Device returned to the customer on ${formatDateTime(ticket.deviceReturnedAt)}${ticket.deviceReturnedBy ? ` by ${ticket.deviceReturnedBy.fullName}` : ''}.`;
  } else if (ticket.isClosed) {
    summary = 'The device is still at the shop. Record the return when the customer collects it.';
  } else if (!ticket.assignedTechnician) {
    const declined = ticket.lastDecline ? `${ticket.lastDecline.technician?.fullName} declined this job: "${ticket.lastDecline.reason}". ` : '';
    summary = a.canAssign
      ? `${declined}Assign ${declined ? 'another' : 'a'} technician to start the repair.`
      : `${declined}Waiting for the front desk to assign a technician.`;
  } else if (ticket.assignmentStatus === 'PENDING') {
    summary = `Waiting for ${tech} to accept the job.`;
  } else if (ticket.status === 'AWAITING_APPROVAL' && request) {
    summary = 'Waiting for the customer to approve or decline on their tracking page.';
  } else if (ticket.status === 'AWAITING_PARTS' && request) {
    summary = `Waiting for the customer to provide: ${request.title}. When they confirm on their tracking page, the ticket returns to Diagnosing.`;
  } else if (!a.transitions.length) {
    summary = `With ${tech}. Only the assigned technician updates repair progress.`;
  }

  const info = (t) => stepInfo(ticket.status, t.to) || { label: STATUS[t.to]?.label };
  const work = a.transitions.filter((t) => !info(t).danger);
  const danger = a.transitions.filter((t) => info(t).danger);
  if (ticket.status === 'QUALITY_CHECK' && a.transitions.length) {
    summary = 'Test the device, then choose the result.';
  }
  if (!summary && !work.length && !danger.length && !a.canRecordReturn && !a.canRespondToAssignment) return null;

  return (
    <Card title="Next step" subtitle={`Now: ${STATUS[ticket.status]?.label}`}>
      <View style={{ gap: 10, marginTop: 10 }}>
        <ErrorBox>{error}</ErrorBox>
        {summary ? <Text style={{ color: '#475569' }}>{summary}</Text> : null}
        {a.canRespondToAssignment && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Accept job" busy={busy === 'accept'} onPress={() => post('accept', 'assignment/respond', { accept: true }, 'You accepted the job.')} style={{ flex: 1 }} />
            <Button title="Decline job" variant="ghostDanger" onPress={onDecline} style={{ flex: 1 }} />
          </View>
        )}
        {work.map((t, i) => (
          <Button key={t.to} title={info(t).label} variant={i === 0 ? 'primary' : 'secondary'} onPress={() => onStep(t)} />
        ))}
        {danger.map((t) => (
          <Button key={t.to} title={info(t).label} variant="ghostDanger" onPress={() => onStep(t)} />
        ))}
        {a.canRecordReturn && <Button title="Record device returned" busy={busy === 'return'} onPress={recordReturn} />}
      </View>
    </Card>
  );
}

/** What the customer was asked to approve, their answer, and the conversation (FR-26, FR-29). */
function ApprovalCard({ ticket, onDone }) {
  const r = ticket.approval;
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!r) return null;
  const open = r.status === 'PENDING';
  const parts = r.kind === 'PARTS';

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/approval/messages`, { body });
      setBody('');
      setBusy(false);
      onDone('Reply sent to the customer.');
    } catch (err) {
      setError(readError(err).message);
      setBusy(false);
    }
  };

  let outcome = null;
  if (['APPROVED', 'DECLINED', 'PROVIDED'].includes(r.status)) {
    const verb = { APPROVED: 'Approved', DECLINED: 'Declined', PROVIDED: 'Parts provided' }[r.status];
    const who = r.decidedBy === 'CUSTOMER' ? 'the customer on the tracking page' : r.decider?.fullName || 'staff';
    outcome = `${verb} by ${who}, ${formatDateTime(r.decidedAt)}.${r.decisionNote ? ` "${r.decisionNote}"` : ''}`;
  }

  return (
    <Card title={parts ? 'Parts from the customer' : 'Customer approval'} subtitle={`Asked by ${r.requestedBy?.fullName}, ${formatDateTime(r.createdAt)}`}>
      <View style={{ backgroundColor: colors.bg, borderRadius: 10, padding: 12, marginTop: 10, gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{parts ? `Parts: ${r.title}` : r.title}</Text>
          <Badge tone={APPROVAL_STATUS[r.status]?.tone}>{APPROVAL_STATUS[r.status]?.label}</Badge>
        </View>
        {r.estimatedCost != null && <Text style={{ fontWeight: '600', color: colors.text }}>{formatRs(r.estimatedCost)}</Text>}
        {r.details ? <Text style={{ color: '#475569' }}>{r.details}</Text> : null}
        {outcome ? <Text style={{ color: colors.text, marginTop: 4 }}>{outcome}</Text> : null}
      </View>

      {r.messages.map((m) => {
        const staff = m.sender === 'STAFF';
        return (
          <View key={m.id} style={{ alignItems: staff ? 'flex-end' : 'flex-start', marginTop: 8 }}>
            <View style={{ maxWidth: '85%', backgroundColor: staff ? '#FFF4D6' : colors.divider, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 }}>
              <Text style={{ fontSize: 12, color: colors.muted, fontWeight: '600' }}>{staff ? m.staff?.fullName || 'Shop' : 'Customer'}</Text>
              <Text style={{ color: colors.text }}>{m.body}</Text>
              <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{formatDateTime(m.createdAt)}</Text>
            </View>
          </View>
        );
      })}

      {open && ticket.actions.canMessageCustomer && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, alignItems: 'center' }}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Reply to the customer"
            placeholderTextColor="#94A3B8"
            maxLength={1000}
            style={[ui.input, { flex: 1, minWidth: 0 }]}
            accessibilityLabel="Reply to the customer"
          />
          <Button title="Send" busy={busy} disabled={!body.trim()} onPress={send} />
        </View>
      )}
      <ErrorBox>{error}</ErrorBox>
      {open && parts && (
        <Text style={[ui.hint, { marginTop: 10 }]}>
          If they cannot provide them, cancel the ticket.
        </Text>
      )}
      {ticket.earlierApprovals.length > 0 && (
        <Text style={[ui.hint, { marginTop: 8 }]}>
          Earlier requests: {ticket.earlierApprovals.map((e) => `${e.title} (${APPROVAL_STATUS[e.status]?.label})`).join(', ')}
        </Text>
      )}
    </Card>
  );
}

/** Who repairs this device, with every past assignment (FR-30). */
function Technician({ ticket, onAssign }) {
  const a = ticket.actions;
  const t = ticket.assignedTechnician;
  const past = ticket.assignments.filter((x) => x.unassignedAt);
  return (
    <Card title="Technician">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 10 }}>
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Text style={[ui.rowValue, { fontWeight: '600', marginTop: 0, color: t ? colors.text : colors.muted }]}>{t ? t.fullName : 'Not assigned yet'}</Text>
          {ticket.assignmentStatus === 'PENDING' && <Badge tone="amber">Not accepted yet</Badge>}
        </View>
        {a.canAssign && <Button title={t ? 'Change technician' : 'Assign'} variant={t ? 'secondary' : 'primary'} onPress={onAssign} />}
      </View>
      {past.length > 0 && (
        <View style={{ marginTop: 12 }}>
          <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 0.8, color: colors.muted }}>EARLIER</Text>
          {past.map((x) => (
            <Text key={x.id} style={[ui.hint, { color: '#475569' }]}>
              {x.technician?.fullName}: {formatDateTime(x.assignedAt)} to {formatDateTime(x.unassignedAt)}
              {x.status === 'DECLINED' ? <Text style={{ color: colors.danger }}> · declined: {x.declineReason}</Text> : null}
            </Text>
          ))}
        </View>
      )}
    </Card>
  );
}

/** The customer's QR tracking code, the same one printed on the receipt. */
function Tracking({ ticket, canManage, onReceipt }) {
  const [tracking, setTracking] = useState(undefined); // undefined = loading, null = none
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    api
      .get(`/tickets/${ticket.id}/tracking-link`)
      .then(({ data }) => alive && setTracking(data.tracking))
      .catch((err) => alive && setError(readError(err).message));
    return () => {
      alive = false;
    };
  }, [ticket.id, ticket.version]);

  return (
    <Card title="Customer tracking">
      <View style={{ marginTop: 10 }}>
        <ErrorBox>{error}</ErrorBox>
        {tracking === undefined && !error && <Text style={ui.hint}>Loading QR code…</Text>}
        {tracking && (
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Image source={{ uri: tracking.qrDataUrl }} style={{ width: 112, height: 112, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 4 }} accessibilityLabel="QR code for the customer's tracking page" />
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#475569' }}>The customer scans this to follow the repair. No account needed.</Text>
              <Text style={[ui.hint, { marginBottom: 6 }]}>Valid until {formatDate(tracking.expiresAt)}</Text>
              <LinkText onPress={onReceipt}>Print receipt</LinkText>
            </View>
          </View>
        )}
        {tracking === null && (
          <View>
            <Text style={{ color: '#475569', marginBottom: 6 }}>No active QR code for this ticket.</Text>
            {canManage && !ticket.isClosed && <LinkText onPress={onReceipt}>Create one on the receipt page</LinkText>}
          </View>
        )}
      </View>
    </Card>
  );
}

function Photos({ ticket, canManage, onView, onDone }) {
  const can = canManage && !ticket.isClosed;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const n = ticket.photos.length;

  const add = async (from) => {
    setError(null);
    try {
      const picked = await pickPhotos(from, Math.min(MAX_PHOTOS, MAX_PER_TICKET - n));
      if (!picked.length) return;
      setBusy(true);
      const data = await uploadPhotos(ticket.id, picked);
      setBusy(false);
      onDone(`${data.added} photo${data.added > 1 ? 's' : ''} added.`);
    } catch (err) {
      setBusy(false);
      setError(err.message);
    }
  };

  const remove = async (photo) => {
    if (!(await confirm('Remove this photo?', 'The photo will be removed from the ticket.', 'Remove'))) return;
    try {
      await api.delete(`/tickets/${ticket.id}/photos/${photo.id}`);
      onDone('Photo removed.');
    } catch (err) {
      notify('Could not remove the photo', readError(err).message);
    }
  };

  return (
    <Card title="Photos" subtitle={n ? `${n} photo${n > 1 ? 's' : ''} taken at intake.` : 'No photos yet.'}>
      <ErrorBox>{error}</ErrorBox>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: n ? 10 : 0 }}>
        {ticket.photos.map((p) => (
          <View key={p.id}>
            <Pressable onPress={() => onView(p)} accessibilityLabel={p.originalName || 'Ticket photo'}>
              <AuthImage path={`/tickets/${ticket.id}/photos/${p.id}`} style={{ width: 96, height: 96, borderRadius: 10, borderWidth: 1, borderColor: colors.cardBorder }} />
            </Pressable>
            {can && (
              <Pressable
                onPress={() => remove(p)}
                accessibilityLabel="Remove photo"
                hitSlop={6}
                style={{ position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}
              >
                <Text style={{ fontWeight: '700', color: '#334155', fontSize: 12 }}>✕</Text>
              </Pressable>
            )}
          </View>
        ))}
      </View>
      {can && n < MAX_PER_TICKET && (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <Button title="Take photo" variant="secondary" busy={busy} onPress={() => add('camera')} style={{ flex: 1 }} />
          <Button title="Add photos" variant="secondary" disabled={busy} onPress={() => add('library')} style={{ flex: 1 }} />
        </View>
      )}
    </Card>
  );
}

function PhotoViewer({ ticket, photo, onClose }) {
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} transparent>
      <SafeAreaView style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.95)' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 }}>
          <Text style={{ color: colors.white, fontWeight: '600', flex: 1 }} numberOfLines={1}>
            {photo.originalName || 'Photo'}
          </Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
            <Text style={{ color: colors.brand, fontWeight: '700', fontSize: 16 }}>Close</Text>
          </Pressable>
        </View>
        <AuthImage path={`/tickets/${ticket.id}/photos/${photo.id}`} style={{ flex: 1 }} contain />
        <Text style={{ color: '#CBD5E1', fontSize: 12, padding: 16 }}>
          Added {formatDateTime(photo.createdAt)} by {photo.uploadedBy?.fullName}
        </Text>
      </SafeAreaView>
    </Modal>
  );
}

/** Saved test reports, newest first (FR-48). Staff only. */
function QualityChecks({ ticket }) {
  if (!ticket.qualityChecks.length) return null;
  return (
    <Card title="Test reports" subtitle="Written at quality check. Staff only.">
      {ticket.qualityChecks.map((q, i) => (
        <View key={q.id} style={{ marginTop: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.divider, paddingTop: i ? 12 : 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Badge tone={q.result === 'PASSED' ? 'green' : 'red'}>{q.result === 'PASSED' ? 'Passed' : 'Failed'}</Badge>
            <Text style={ui.hint}>
              then {STATUS[q.nextStatus]?.label} · <Text style={{ fontWeight: '600', color: '#334155' }}>{q.testedBy?.fullName}</Text> {formatDateTime(q.createdAt)}
            </Text>
          </View>
          <Text style={{ color: colors.text, marginTop: 6 }}>{q.report}</Text>
        </View>
      ))}
    </Card>
  );
}

/** Staff-only notes: diagnosis, repair work, internal messages (FR-31 to FR-33). Never shown to the customer. */
function Notes({ ticket, onDone }) {
  const a = ticket.actions;
  const kinds = a.canWriteWorkNotes ? ['DIAGNOSIS', 'REPAIR', 'INTERNAL'] : ['INTERNAL'];
  const canAdd = a.canAddNotes;
  const [kind, setKind] = useState(kinds[0]);
  const [body, setBody] = useState('');
  const [minutes, setMinutes] = useState('');
  const [parts, setParts] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const isWork = kind !== 'INTERNAL';

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/notes`, {
        kind,
        body,
        ...(isWork && minutes !== '' ? { timeSpentMinutes: Number(minutes) } : {}),
        ...(isWork ? { partsRequired: parts } : {}),
      });
      setBody('');
      setMinutes('');
      setParts('');
      setBusy(false);
      onDone('Note added.');
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };

  return (
    <Card title="Notes" subtitle="Staff only. The customer never sees notes.">
      {!canAdd && !ticket.notes.length && <Text style={[ui.hint, { marginTop: 8 }]}>No notes yet.</Text>}
      {canAdd && (
        <View style={{ marginTop: 12 }}>
          <ErrorBox>{error?.fields && Object.keys(error.fields).length ? null : error?.message}</ErrorBox>
          {kinds.length > 1 && <Chips label="Kind of note" options={kinds.map((k) => ({ value: k, label: NOTE_KIND[k].label }))} value={kind} onChange={setKind} />}
          <Field label={kinds.length > 1 ? 'Note' : 'Internal note'} multiline placeholder={NOTE_KIND[kind].hint} value={body} onChangeText={setBody} error={error?.fields?.body} />
          {isWork && (
            <>
              <Field
                label="Time spent"
                optional
                keyboardType="number-pad"
                value={minutes}
                onChangeText={(v) => setMinutes(v.replace(/[^0-9]/g, ''))}
                error={error?.fields?.timeSpentMinutes}
              />
              <Field label="Parts required" optional placeholder="e.g. Display flex cable" value={parts} onChangeText={setParts} error={error?.fields?.partsRequired} />
            </>
          )}
          <Button title="Add note" busy={busy} disabled={!body.trim()} onPress={save} />
        </View>
      )}
      {ticket.notes.map((n, i) => (
        <View key={n.id} style={{ marginTop: 14, borderTopWidth: canAdd || i ? 1 : 0, borderTopColor: colors.divider, paddingTop: canAdd || i ? 12 : 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Badge tone={NOTE_KIND[n.kind]?.tone}>{NOTE_KIND[n.kind]?.label}</Badge>
            <Text style={ui.hint}>
              <Text style={{ fontWeight: '600', color: '#334155' }}>{n.author?.fullName}</Text> {formatDateTime(n.createdAt)}
            </Text>
          </View>
          <Text style={{ color: colors.text, marginTop: 6 }}>{n.body}</Text>
          {(n.timeSpentMinutes != null || n.partsRequired) && (
            <Text style={ui.hint}>
              {n.timeSpentMinutes != null ? `Time: ${formatMinutes(n.timeSpentMinutes)}` : ''}
              {n.timeSpentMinutes != null && n.partsRequired ? ' · ' : ''}
              {n.partsRequired ? `Parts: ${n.partsRequired}` : ''}
            </Text>
          )}
        </View>
      ))}
    </Card>
  );
}
