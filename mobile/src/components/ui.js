/**
 * Small building blocks shared by the mobile screens, styled like the web app.
 */
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';
import { clay } from '../theme/clay';

const TONES = {
  slate: { bg: colors.divider, fg: '#334155' },
  amber: { bg: '#FEF3C7', fg: '#92400E' },
  teal: { bg: '#FFF4D6', fg: '#9A5B00' },
  green: { bg: '#D1FAE5', fg: '#065F46' },
  red: { bg: '#FEE2E2', fg: '#B91C1C' },
};

export function Badge({ tone = 'slate', children }) {
  const t = TONES[tone] || TONES.slate;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <Text style={[styles.badgeText, { color: t.fg }]}>{children}</Text>
    </View>
  );
}

export function Button({ title, onPress, variant = 'primary', busy = false, disabled = false, style }) {
  const v = {
    primary: { bg: colors.brand, fg: colors.white, border: colors.brand },
    secondary: { bg: colors.white, fg: colors.text, border: colors.border },
    danger: { bg: colors.danger, fg: colors.white, border: colors.danger },
    ghostDanger: { bg: colors.white, fg: colors.danger, border: '#FECACA' },
  }[variant];
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, { backgroundColor: v.bg, borderColor: v.border }, off && { opacity: 0.5 }, pressed && { opacity: 0.8 }, style]}
    >
      {busy ? <ActivityIndicator color={v.fg} /> : <Text style={[styles.buttonText, { color: v.fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Card({ title, subtitle, children, style }) {
  return (
    <View style={[styles.card, style]}>
      {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
      {subtitle ? <Text style={styles.cardSubtitle}>{subtitle}</Text> : null}
      {children}
    </View>
  );
}

export function Field({ label, optional, error, hint, multiline, style, ...props }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? (
        <Text style={styles.label}>
          {label}
          {optional ? <Text style={styles.optional}> (optional)</Text> : null}
        </Text>
      ) : null}
      <TextInput
        placeholderTextColor="#94A3B8"
        multiline={multiline}
        style={[styles.input, multiline && { minHeight: 84, textAlignVertical: 'top' }, error && { borderColor: colors.danger }, style]}
        {...props}
      />
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

/** A row of choices, one selected. options: [{ value, label }] */
export function Chips({ label, options, value, onChange }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.chips}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ErrorBox({ children }) {
  if (!children) return null;
  return (
    <View style={styles.errorBox}>
      <Text style={{ color: colors.danger }}>{children}</Text>
    </View>
  );
}

export function InfoBox({ children, tone = 'info' }) {
  if (!children) return null;
  const bg = tone === 'success' ? '#ECFDF5' : '#F0F9FF';
  const fg = tone === 'success' ? '#065F46' : '#075985';
  return (
    <View style={[styles.errorBox, { backgroundColor: bg, borderColor: bg }]}>
      <Text style={{ color: fg }}>{children}</Text>
    </View>
  );
}

/** A screen-high sheet with an orange title bar (same style as the app's top bar) and a Close button, for forms and pickers. */
export function Sheet({ visible, title, onClose, children }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet" statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: colors.brand }}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle} numberOfLines={2}>
              {title}
            </Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
              <Text style={{ color: colors.white, fontWeight: '700', fontSize: 16 }}>Close</Text>
            </Pressable>
          </View>
        </SafeAreaView>
        <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export function Row({ label, value }) {
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value || '—'}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' },
  badgeText: { fontSize: 12, fontWeight: '600' },
  button: { borderRadius: 10, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', minHeight: 46 },
  buttonText: { fontWeight: '700', fontSize: 15 },
  // Big boxes use the clay look (soft, puffy, white), like the web app.
  card: { ...clay, padding: 16, marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  cardSubtitle: { fontSize: 13, color: colors.muted, marginTop: 2 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6 },
  optional: { fontWeight: '400', color: '#94A3B8' },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.text, backgroundColor: colors.white },
  error: { color: colors.danger, fontSize: 13, marginTop: 4 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.white },
  chipOn: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  chipText: { color: colors.text, fontSize: 14 },
  chipTextOn: { color: '#9A5B00', fontWeight: '700' },
  errorBox: { borderWidth: 1, borderColor: '#FECACA', backgroundColor: colors.dangerSoft, borderRadius: 10, padding: 12, marginBottom: 12 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colors.brand },
  sheetTitle: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.white },
  rowLabel: { fontSize: 12, color: colors.muted },
  rowValue: { fontSize: 15, color: colors.text, marginTop: 2 },
});

/** A tickable option with a title and a line of explanation. */
export function Check({ checked, onChange, title, text }) {
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 14 }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: 2,
          borderColor: checked ? colors.brand : colors.border,
          backgroundColor: checked ? colors.brand : colors.white,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 1,
        }}
      >
        {checked ? <Text style={{ color: colors.white, fontWeight: '800', fontSize: 13 }}>✓</Text> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '600', color: colors.text, fontSize: 15 }}>{title}</Text>
        {text ? <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>{text}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Choices shown as cards with a title and description, one selected (like the web's radio cards). */
export function ChoiceCards({ label, options, value, onChange, error }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={{ gap: 8 }}>
        {options.map((o) => {
          const on = o.value === value;
          const danger = o.danger && on;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={{
                borderWidth: on ? 2 : 1,
                borderColor: danger ? colors.danger : on ? colors.brand : colors.border,
                backgroundColor: danger ? colors.dangerSoft : on ? colors.brandSoft : colors.white,
                borderRadius: 10,
                padding: on ? 11 : 12,
              }}
            >
              <Text style={{ fontWeight: '600', color: colors.text }}>{o.label}</Text>
              {o.text ? <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>{o.text}</Text> : null}
            </Pressable>
          );
        })}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/** Page title and description at the top of a screen. */
export function PageHeader({ title, description, children }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={{ fontSize: 24, fontWeight: '700', color: colors.text }}>{title}</Text>
      {description ? <Text style={{ color: colors.muted, marginTop: 4, fontSize: 14 }}>{description}</Text> : null}
      {children}
    </View>
  );
}

export function LinkText({ children, onPress, style }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" hitSlop={8}>
      <Text style={[{ color: colors.brandDark, fontWeight: '600', fontSize: 14 }, style]}>{children}</Text>
    </Pressable>
  );
}

/** A drop-down: shows the chosen option, opens a list to pick from (like a web <select>). */
export function Select({ label, value, options, onChange, placeholder = 'Choose…', style }) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  return (
    <View style={style}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label || placeholder}
        style={[styles.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
      >
        <Text style={{ color: chosen ? colors.text : '#94A3B8', fontSize: 15, flex: 1 }} numberOfLines={1}>
          {chosen ? chosen.label : placeholder}
        </Text>
        <Text style={{ color: colors.muted, marginLeft: 6 }}>▾</Text>
      </Pressable>
      <Sheet visible={open} title={label || placeholder} onClose={() => setOpen(false)}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={String(o.value)}
              disabled={o.disabled}
              onPress={() => {
                setOpen(false);
                onChange(o.value);
              }}
              style={({ pressed }) => [
                { padding: 14, borderRadius: 10, borderWidth: 1, borderColor: on ? colors.brand : colors.cardBorder, backgroundColor: on ? colors.brandSoft : colors.white, marginBottom: 8 },
                o.disabled && { opacity: 0.5 },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Text style={{ color: colors.text, fontWeight: on ? '700' : '400', fontSize: 15 }}>{o.label}</Text>
              {o.text ? <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>{o.text}</Text> : null}
            </Pressable>
          );
        })}
      </Sheet>
    </View>
  );
}
