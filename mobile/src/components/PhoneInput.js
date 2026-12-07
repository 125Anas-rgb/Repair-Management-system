import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COUNTRIES, findCountry } from '../lib/countries';
import { buildPhone, checkPhone, countryHint, maxTypedDigits, splitPhone } from '../lib/phone';
import { colors } from '../theme/colors';

/**
 * Phone number field: tap the country button, pick a country (searchable),
 * its calling code appears, then type the number. Digits are checked against
 * that country's rules and typing stops at its maximum.
 * onChangeText receives the full international number (+923001234567), or '' when empty.
 */
export default function PhoneInput({ label, value, onChangeText, error, kind = 'mobile' }) {
  const [initial] = useState(() => splitPhone(value));
  const [country, setCountry] = useState(initial.country);
  const [digits, setDigits] = useState(initial.digits);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [touched, setTouched] = useState(false);

  const c = findCountry(country);
  const hint = countryHint(country, kind);
  const check = checkPhone(country, digits, kind);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^\+/, '');
    if (!q) return COUNTRIES;
    return COUNTRIES.filter((x) => x.name.toLowerCase().includes(q) || x.dial.startsWith(q) || x.code.toLowerCase() === q);
  }, [search]);

  const choose = (code) => {
    const trimmed = digits.slice(0, maxTypedDigits(code, digits, kind));
    setCountry(code);
    setDigits(trimmed);
    setPicking(false);
    setSearch('');
    onChangeText(buildPhone(code, trimmed));
  };

  const onDigits = (text) => {
    const next = text.replace(/\D/g, '');
    if (next.length > maxTypedDigits(country, next, kind)) return;
    setDigits(next);
    onChangeText(buildPhone(country, next));
  };

  // Only three states under the field: empty (nothing), valid, invalid. A server error (e.g. already used) wins.
  // "Invalid" shows once the user has left the field, so it does not flash while they are still typing.
  const shownError = error || (touched && check.state !== 'valid' && check.state !== 'empty' ? 'Invalid number' : null);

  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.box, shownError && { borderColor: colors.danger }]}>
        <Pressable
          onPress={() => setPicking(true)}
          style={styles.country}
          accessibilityRole="button"
          accessibilityLabel={`Country: ${c.name}, +${c.dial}. Tap to change.`}
        >
          <Text style={styles.flag}>{c.flag}</Text>
          <Text style={styles.dial}>+{c.dial}</Text>
          <Text style={styles.caret}>▾</Text>
        </Pressable>
        <TextInput
          style={styles.input}
          value={digits}
          onChangeText={onDigits}
          onBlur={() => setTouched(true)}
          keyboardType="phone-pad"
          placeholder={hint.example}
          placeholderTextColor={colors.muted}
          autoComplete="tel"
        />
      </View>
      {shownError ? (
        <Text style={styles.error}>{shownError}</Text>
      ) : check.state === 'valid' ? (
        <Text style={styles.valid}>✓ Valid number</Text>
      ) : null}

      <Modal visible={picking} animationType="slide" onRequestClose={() => setPicking(false)}>
        <SafeAreaView style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Choose country</Text>
            <Pressable onPress={() => setPicking(false)} hitSlop={12}>
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>
          <TextInput
            style={styles.search}
            value={search}
            onChangeText={setSearch}
            placeholder="Search country or code"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
            autoFocus
          />
          <FlatList
            data={list}
            keyExtractor={(x) => x.code}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={20}
            renderItem={({ item }) => (
              <Pressable onPress={() => choose(item.code)} style={[styles.row, item.code === country && styles.rowActive]}>
                <Text style={styles.flag}>{item.flag}</Text>
                <Text style={styles.rowName}>{item.name}</Text>
                <Text style={styles.rowDial}>+{item.dial}</Text>
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6, marginTop: 12 },
  box: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    overflow: 'hidden',
  },
  country: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    backgroundColor: colors.bg,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  flag: { fontSize: 18, marginRight: 6 },
  dial: { fontSize: 16, fontWeight: '600', color: colors.text },
  caret: { fontSize: 11, color: colors.muted, marginLeft: 4 },
  input: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text },
  error: { color: colors.danger, fontSize: 12, marginTop: 4 },
  valid: { color: '#047857', fontSize: 12, marginTop: 4 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 4 },
  sheet: { flex: 1, backgroundColor: colors.white },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  close: { fontSize: 16, color: colors.brandDark, fontWeight: '600' },
  search: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.divider },
  rowActive: { backgroundColor: colors.brandSoft },
  rowName: { flex: 1, fontSize: 16, color: colors.text },
  rowDial: { fontSize: 15, color: colors.muted },
});
