import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { hasRole } from './src/lib/labels';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import TicketsScreen from './src/screens/TicketsScreen';
import TicketScreen from './src/screens/TicketScreen';
import NewTicketScreen from './src/screens/NewTicketScreen';
import ReceiptScreen from './src/screens/ReceiptScreen';
import StaffScreen from './src/screens/StaffScreen';
import ShopSettingsScreen from './src/screens/ShopSettingsScreen';
import {
  ChangePasswordScreen,
  ForgotPasswordScreen,
  NoShopScreen,
  RegisterShopScreen,
  ResetPasswordScreen,
} from './src/screens/AccountScreens';
import MenuButton from './src/components/Menu';
import { colors } from './src/theme/colors';

const Stack = createNativeStackNavigator();
const bare = { headerShown: false };

/**
 * The same pages as the web app. Which set is offered depends on the sign-in state and the
 * person's roles, so the app switches by itself after sign-in, registration or a role change.
 */
function RootNavigator() {
  const { user, shop, roles, checking } = useAuth();

  if (checking) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  let screens;
  if (!user) {
    // Public pages
    screens = (
      <>
        <Stack.Screen name="Login" component={LoginScreen} options={bare} />
        <Stack.Screen name="RegisterShop" component={RegisterShopScreen} options={bare} />
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={bare} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} options={bare} />
      </>
    );
  } else if (user.mustChangePassword) {
    screens = <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={bare} />;
  } else if (!shop) {
    // Signed in, no shop: platform owner, or someone who still has to register a shop
    screens = (
      <>
        <Stack.Screen name="NoShop" component={NoShopScreen} options={bare} />
        <Stack.Screen name="RegisterShop" component={RegisterShopScreen} options={bare} />
        <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={bare} />
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={bare} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} options={bare} />
      </>
    );
  } else {
    // Signed in with a shop: the same menu as the web sidebar
    const withMenu = { headerRight: () => <MenuButton /> };
    screens = (
      <>
        <Stack.Screen name="Home" component={HomeScreen} options={{ ...withMenu, title: 'Dashboard' }} />
        <Stack.Screen name="Tickets" component={TicketsScreen} options={{ ...withMenu, title: 'Tickets' }} />
        <Stack.Screen name="Ticket" component={TicketScreen} options={{ ...withMenu, title: 'Ticket' }} />
        <Stack.Screen name="Receipt" component={ReceiptScreen} options={{ ...withMenu, title: 'Receipt' }} />
        {hasRole(roles, 'FRONT_DESK') && <Stack.Screen name="NewTicket" component={NewTicketScreen} options={{ ...withMenu, title: 'New ticket' }} />}
        {hasRole(roles, 'SHOP_ADMIN') && (
          <>
            <Stack.Screen name="Staff" component={StaffScreen} options={{ ...withMenu, title: 'Staff' }} />
            <Stack.Screen name="ShopSettings" component={ShopSettingsScreen} options={{ ...withMenu, title: 'Shop settings' }} />
          </>
        )}
        <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={{ title: 'Change password', headerShown: false }} />
        {/* Opened from Change password: "Forgot your current password?" */}
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={bare} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} options={bare} />
      </>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
  headerTintColor: colors.white,                        // title and back arrow in white
  headerStyle: { backgroundColor: colors.brand },       // orange bar, same #ffae00 as the button
  headerTitleStyle: { fontWeight: '700' },              // bold, like the button text
  headerShadowVisible: false,
  contentStyle: { backgroundColor: colors.bg },
}}
    >
      {screens}
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer>
          <RootNavigator />
          <StatusBar style="dark" />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
