import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import { api, readError } from '../lib/api';
import { colors } from '../theme/colors';

/**
 * Shown right after sign-in when the shop admin set a temporary password.
 * The user must choose their own before using the app.
 */
export default function ChangePasswordScreen() {
  const { user, applySession, logout } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const onSubmit = async () => {
    if (form.newPassword !== form.confirm) {
      setError({ message: 'Passwords do not match.', fields: { confirm: 'Passwords do not match.' } });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      await applySession(data);
    } catch (err) {
      setError(readError(err));
    } finally {
      setBusy(false);
    }
  };

  const input = (key, label, hint) => (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, error?.fields?.[key] && styles.inputError]}
        value={form[key]}
        onChangeText={set(key)}
        secureTextEntry
        autoCapitalize="none"
      />
      {error?.fields?.[key] ? (
        <Text style={styles.fieldError}>{error.fields[key]}</Text>
      ) : (
        hint && <Text style={styles.hint}>{hint}</Text>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Set your own password</Text>
          <Text style={styles.subtitle}>
            Welcome, {user?.fullName}. Your admin gave you a temporary password. Choose your own to continue.
          </Text>

          {error && !Object.keys(error.fields || {}).length && (
            <View style={styles.alert}>
              <Text style={styles.alertText}>{error.message}</Text>
            </View>
          )}

          {input('currentPassword', 'Temporary password')}
          {input('newPassword', 'New password', 'At least 8 characters, with a letter and a number.')}
          {input('confirm', 'Confirm new password')}

          <Pressable onPress={onSubmit} disabled={busy} style={({ pressed }) => [styles.button, (pressed || busy) && { opacity: 0.8 }]}>
            {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Save password</Text>}
          </Pressable>
          <Pressable onPress={logout} style={styles.linkButton}>
            <Text style={styles.link}>Sign out</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: 24, paddingTop: 48 },
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  subtitle: { marginTop: 6, marginBottom: 16, color: colors.muted, fontSize: 15, lineHeight: 21 },
  alert: { backgroundColor: colors.dangerSoft, borderRadius: 10, padding: 12, marginBottom: 8 },
  alertText: { color: colors.danger, fontSize: 14 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6, marginTop: 14 },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
  },
  inputError: { borderColor: colors.danger },
  fieldError: { color: colors.danger, fontSize: 12, marginTop: 4 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 4 },
  button: { marginTop: 28, backgroundColor: colors.brand, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: '600' },
  linkButton: { marginTop: 18, alignItems: 'center' },
  link: { color: colors.muted, fontSize: 15 },
});
