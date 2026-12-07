/**
 * The app menu, the same items as the web sidebar: Dashboard, Tickets, Staff, Shop settings,
 * then the signed-in person with Change password and Sign out. Opened from the header.
 */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../auth/AuthContext';
import { hasRole, rolesLabel } from '../lib/labels';
import { colors } from '../theme/colors';
import { clay } from '../theme/clay';
import { Button, Sheet } from './ui';

const NAV = [
  { screen: 'Tickets', label: 'Tickets', roles: ['SHOP_ADMIN', 'FRONT_DESK', 'TECHNICIAN'] },
  { screen: 'NewTicket', label: 'New ticket', roles: ['FRONT_DESK'] },
  { screen: 'Staff', label: 'Staff', roles: ['SHOP_ADMIN'] },
  { screen: 'ShopSettings', label: 'Shop settings', roles: ['SHOP_ADMIN'] },
];

export default function MenuButton() {
  const navigation = useNavigation();
  const { user, shop, roles, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const items = NAV.filter((n) => hasRole(roles, ...n.roles));

  const go = (screen) => {
    setOpen(false);
    if (screen === 'Home') navigation.popToTop();
    // Already open further back: go back to it, so screens do not pile up. Otherwise open it.
    else if (navigation.getState().routes.some((r) => r.name === screen)) navigation.popTo(screen);
    else navigation.navigate(screen);
  };

  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Menu" hitSlop={10} style={{ paddingHorizontal: 6, paddingVertical: 4 }}>
        <Text style={{ fontSize: 22, color: colors.white }}>☰</Text>
      </Pressable>
      <Sheet visible={open} title="Menu" onClose={() => setOpen(false)}>
        <View style={{ marginBottom: 16 }}>
          <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 0.8, color: '#94A3B8' }}>SHOP</Text>
          <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text, marginTop: 4 }}>{shop?.shopName}</Text>
          <Text style={{ color: colors.muted }}>{shop?.shopCode}</Text>
        </View>
        <View style={{ ...clay, marginBottom: 20 }}>
          {items.map((item, i) => (
            <Pressable
              key={item.screen}
              onPress={() => go(item.screen)}
              accessibilityRole="link"
              style={({ pressed }) => [{ padding: 16, borderTopWidth: i ? 1 : 0, borderTopColor: colors.divider }, pressed && { backgroundColor: colors.brandSoft }]}
            >
              <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={{ fontWeight: '600', color: colors.text, fontSize: 15 }}>{user?.fullName}</Text>
        <Text style={{ color: colors.muted, marginBottom: 12 }}>{rolesLabel(roles)}</Text>
        <Button title="Change password" variant="secondary" onPress={() => go('ChangePassword')} style={{ marginBottom: 10 }} />
        <Button
          title="Sign out"
          variant="secondary"
          onPress={() => {
            setOpen(false);
            logout();
          }}
        />
      </Sheet>
    </>
  );
}
