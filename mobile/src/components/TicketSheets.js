/**
 * Full-screen forms used on the ticket screen. Each one posts to the API and calls
 * onDone(message) when it worked, so the ticket screen reloads.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { api, readError } from '../lib/api';
import { DEVICE, PRIORITY, STATUS, stepInfo } from '../lib/tickets';
import { colors } from '../theme/colors';
import { Button, Chips, ErrorBox, Field, Sheet } from './ui';

/** Move the ticket to its next status: asks only for what that step needs. */
export function StepSheet({ ticket, step, onClose, onDone, onReload }) {
  const info = stepInfo(ticket.status, step.to) || { label: STATUS[step.to]?.label };
  const [message, setMessage] = useState('');
  const [testReport, setTestReport] = useState('');
  const [approval, setApproval] = useState({ title: '', details: '', estimatedCost: '' });
  const [parts, setParts] = useState({ list: '', details: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async () => {
    // The customer approves a price, so the cost must be filled in (Rs 0 if the work is free).
    if (step.approvalRequired && !/^\d+$/.test(approval.estimatedCost.trim())) {
      const msg = 'Enter the estimated cost (Rs 0 if free).';
      setError({ message: msg, fields: { 'approval.estimatedCost': msg } });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/status`, {
        to: step.to,
        message,
        version: ticket.version,
        ...(step.testReportRequired ? { testReport } : {}),
        ...(step.approvalRequired
          ? {
              approval: {
                title: approval.title,
                details: approval.details,
                estimatedCost: Number(approval.estimatedCost),
              },
            }
          : {}),
        ...(step.partsRequired ? { parts } : {}),
      });
      onDone(`${ticket.publicRef} is now ${STATUS[step.to]?.label}.`);
    } catch (err) {
      setError({ ...readError(err), code: err.response?.data?.error?.code });
      setBusy(false);
    }
  };

  const blocked =
    (step.testReportRequired && !testReport.trim()) ||
    (step.approvalRequired && approval.title.trim().length < 3) ||
    (step.partsRequired && parts.list.trim().length < 2) ||
    (step.reasonRequired && message.trim().length < 3);
  const f = error?.fields || {};

  return (
    <Sheet visible title={info.label} onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      {error?.code === 'VERSION_CONFLICT' && (
        <Button title="Reload the latest version" variant="secondary" onPress={onReload} style={{ marginBottom: 12 }} />
      )}
      <Text style={{ color: colors.muted, marginBottom: 16 }}>
        {STATUS[ticket.status]?.label} → <Text style={{ fontWeight: '700', color: colors.text }}>{STATUS[step.to]?.label}</Text>. {info.hint}
      </Text>

      {step.approvalRequired && (
        <View style={box}>
          <Field
            label="What should the customer approve?"
            placeholder="e.g. Replace battery"
            value={approval.title}
            onChangeText={(v) => setApproval((a) => ({ ...a, title: v }))}
            error={f['approval.title']}
          />
          <Field
            label="Details"
            optional
            multiline
            placeholder="e.g. Original battery, 3 months warranty, ready in 2 days"
            value={approval.details}
            onChangeText={(v) => setApproval((a) => ({ ...a, details: v }))}
          />
          <Field
            label="Estimated cost (Rs)"
            keyboardType="number-pad"
            hint="Rs 0 if the work is free."
            value={approval.estimatedCost}
            onChangeText={(v) => setApproval((a) => ({ ...a, estimatedCost: v.replace(/[^0-9]/g, '') }))}
            error={f['approval.estimatedCost']}
          />
        </View>
      )}

      {step.partsRequired && (
        <View style={box}>
          <Field
            label="Parts the customer must provide"
            placeholder="e.g. Battery for Galaxy S21"
            value={parts.list}
            onChangeText={(v) => setParts((p) => ({ ...p, list: v }))}
            error={f['parts.list']}
          />
          <Field
            label="Details"
            optional
            multiline
            placeholder="e.g. Original part only; where to buy it"
            value={parts.details}
            onChangeText={(v) => setParts((p) => ({ ...p, details: v }))}
          />
        </View>
      )}

      {step.testReportRequired && (
        <Field
          label="Test report"
          multiline
          placeholder="What you tested and what you found"
          value={testReport}
          onChangeText={setTestReport}
          error={f.testReport}
          hint="Staff only. Saved with the ticket."
        />
      )}

      <Field
        label={step.approvalRequired || step.partsRequired ? 'Extra message for the customer' : 'Message for the customer'}
        optional={!step.reasonRequired}
        multiline
        value={message}
        onChangeText={setMessage}
        error={f.message}
      />

      <Button title={info.label} variant={info.danger ? 'danger' : 'primary'} busy={busy} disabled={blocked} onPress={submit} />
    </Sheet>
  );
}

const box = { borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 12, padding: 12, paddingBottom: 0, marginBottom: 14, backgroundColor: colors.white };

/** The technician turns down an assigned job; the reason goes to the front desk. */
export function DeclineJobSheet({ ticket, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/assignment/respond`, { accept: false, reason, version: ticket.version });
      onDone(`You declined ${ticket.publicRef}. The front desk will assign someone else.`, { leave: true });
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={`Decline ${ticket.publicRef}?`} onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      <Text style={{ color: colors.muted, marginBottom: 14 }}>The front desk sees your reason and gives the job to another technician.</Text>
      <Field label="Reason" multiline value={reason} onChangeText={setReason} error={error?.fields?.reason} placeholder="e.g. No tools for this model, or too much work this week" />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Back" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title="Decline job" variant="danger" busy={busy} disabled={reason.trim().length < 3} onPress={submit} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

/** Front desk picks (or removes) the technician. */
export function AssignSheet({ ticket, onClose, onDone }) {
  const [techs, setTechs] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api
      .get('/tickets/technicians')
      .then(({ data }) => setTechs(data.items))
      .catch((err) => setError(readError(err).message));
  }, []);

  const choose = async (technicianId) => {
    setBusyId(technicianId || 'none');
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/assign`, { technicianId, version: ticket.version });
      onDone(technicianId ? `Assigned to ${techs?.find((t) => t.id === technicianId)?.fullName}.` : 'Technician removed.');
    } catch (err) {
      setError(readError(err).message);
      setBusyId(null);
    }
  };

  const current = ticket.assignedTechnician?.id;
  const declined = new Set(ticket.assignments.filter((a) => a.status === 'DECLINED').map((a) => a.technician?.id));

  return (
    <Sheet visible title={current ? 'Change technician' : 'Assign a technician'} onClose={onClose}>
      <ErrorBox>{error}</ErrorBox>
      {!techs && !error ? <ActivityIndicator color={colors.brand} /> : null}
      {techs?.length === 0 && <Text style={{ color: colors.muted }}>Nobody in this shop works as a technician yet. The shop admin can set this on the Staff page.</Text>}
      {techs?.map((t) => {
        const on = t.id === current;
        return (
          <Pressable
            key={t.id}
            disabled={on || busyId !== null}
            onPress={() => choose(t.id)}
            style={({ pressed }) => [techRow, on && { borderColor: colors.brand, backgroundColor: colors.brandSoft }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600', color: colors.text, fontSize: 15 }}>{t.fullName}</Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>
                {t.openTickets} open
                {declined.has(t.id) ? ' · declined this job before' : ''}
              </Text>
            </View>
            {busyId === t.id ? <ActivityIndicator color={colors.brand} /> : <Text style={{ color: on ? '#9A5B00' : colors.brandDark, fontWeight: '600' }}>{on ? 'Current' : 'Choose'}</Text>}
          </Pressable>
        );
      })}
      {current && ticket.actions.canUnassign && (
        <Button title="Remove technician" variant="ghostDanger" busy={busyId === 'none'} onPress={() => choose(null)} style={{ marginTop: 8 }} />
      )}
    </Sheet>
  );
}

const techRow = { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 12, padding: 14, marginBottom: 10, backgroundColor: colors.white };

/**
 * Cancel a ticket. Front desk cancels on the customer's request before repair starts; the shop admin
 * can close any open ticket that has a problem (asAdmin). Both end as Cancelled with a reason.
 */
export function CloseSheet({ ticket, asAdmin, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tickets/${ticket.id}/${asAdmin ? 'admin-close' : 'cancel'}`, { reason, version: ticket.version });
      onDone(`${ticket.publicRef} was ${asAdmin ? 'closed' : 'cancelled'}.`);
    } catch (err) {
      setError(readError(err));
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={`${asAdmin ? 'Close' : 'Cancel'} ${ticket.publicRef}?`} onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      <Text style={{ color: colors.muted, marginBottom: 14 }}>
        {asAdmin
          ? 'Use this only when a ticket has a problem that cannot be solved in the normal way (a complaint, a mistake, a ticket stuck too long). It is closed as Cancelled from any stage. The customer sees your reason on their tracking page; front desk then returns the device.'
          : 'When the customer no longer wants the repair.\nRemember to return the device.'}
      </Text>
      <Field
        label="Reason"
        multiline
        placeholder={asAdmin ? 'e.g. Closed after a customer complaint; please collect your device' : 'e.g. Customer decided not to repair'}
        value={reason}
        onChangeText={setReason}
        error={error?.fields?.reason}
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Keep ticket" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title={asAdmin ? 'Close ticket' : 'Cancel ticket'} variant="danger" busy={busy} onPress={submit} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

/** Edit intake details. Sends the version it loaded; a 409 means someone else saved first. */
export function EditSheet({ ticket, onClose, onDone, onReload }) {
  const [form, setForm] = useState({
    category: ticket.deviceCategory,
    brand: ticket.brand,
    model: ticket.model,
    serialImei: ticket.serialImei || '',
    reportedIssue: ticket.reportedIssue,
    intakeCondition: ticket.intakeCondition || '',
    accessories: ticket.accessories || '',
    priority: ticket.priority,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (v) => setForm((f) => ({ ...f, [key]: v }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/tickets/${ticket.id}`, {
        version: ticket.version,
        device: { category: form.category, brand: form.brand, model: form.model, serialImei: form.serialImei },
        reportedIssue: form.reportedIssue,
        intakeCondition: form.intakeCondition,
        accessories: form.accessories,
        priority: form.priority,
      });
      onDone('Ticket updated.');
    } catch (err) {
      setError({ ...readError(err), code: err.response?.data?.error?.code });
      setBusy(false);
    }
  };
  const f = error?.fields || {};

  return (
    <Sheet visible title={`Edit ${ticket.publicRef}`} onClose={onClose}>
      <ErrorBox>{error?.message}</ErrorBox>
      {error?.code === 'VERSION_CONFLICT' && <Button title="Reload the latest version" variant="secondary" onPress={onReload} style={{ marginBottom: 12 }} />}
      <Chips label="Device type" options={Object.entries(DEVICE).map(([value, label]) => ({ value, label }))} value={form.category} onChange={set('category')} />
      <Field label="Brand" value={form.brand} onChangeText={set('brand')} error={f['device.brand']} />
      <Field label="Model" value={form.model} onChangeText={set('model')} error={f['device.model']} />
      <Field label="Serial number / IMEI" optional value={form.serialImei} onChangeText={set('serialImei')} error={f['device.serialImei']} />
      <Field label="Problem reported" multiline value={form.reportedIssue} onChangeText={set('reportedIssue')} error={f.reportedIssue} />
      <Field label="Condition at intake" optional multiline value={form.intakeCondition} onChangeText={set('intakeCondition')} error={f.intakeCondition} />
      <Field label="Accessories" optional value={form.accessories} onChangeText={set('accessories')} error={f.accessories} />
      <Chips label="Priority" options={Object.entries(PRIORITY).map(([value, p]) => ({ value, label: p.label }))} value={form.priority} onChange={set('priority')} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Close" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title="Save changes" busy={busy} onPress={submit} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}
