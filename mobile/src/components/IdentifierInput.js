import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors } from '../theme/colors';
import PhoneInput from './PhoneInput';
import { Field } from './ui';

/** Sign-in identifier: phone number (with country) or email, chosen by a switch. */
export default function IdentifierInput({ value, onChange, error }) {
  const [mode, setMode] = useState('phone');
  return (
    <View>
      <View style={{ flexDirection: 'row', backgroundColor: colors.cardBorder, borderRadius: 10, padding: 3, marginBottom: 14 }}>
        {[
          ['phone', 'Phone number'],
          ['email', 'Email'],
        ].map(([key, text]) => (
          <Pressable
            key={key}
            onPress={() => {
              setMode(key);
              onChange('');
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === key }}
            style={{ flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', backgroundColor: mode === key ? colors.white : 'transparent' }}
          >
            <Text style={{ fontWeight: '600', color: mode === key ? colors.text : colors.muted }}>{text}</Text>
          </Pressable>
        ))}
      </View>
      {mode === 'phone' ? (
        <PhoneInput key="phone" label="Phone number" value={value} onChangeText={onChange} error={error} />
      ) : (
        <Field label="Email" value={value} onChangeText={onChange} error={error} autoCapitalize="none" keyboardType="email-address" placeholder="you@shop.com" />
      )}
    </View>
  );
}
