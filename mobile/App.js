import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import ChangePasswordScreen from './src/screens/ChangePasswordScreen';
import { colors } from './src/theme/colors';

const Stack = createNativeStackNavigator();

/** Signed in but not part of any shop (e.g. platform owner, or all memberships deactivated). */
function NoShopScreen() {
  const { user, logout } = useAuth();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text, textAlign: 'center' }}>No shop on this account</Text>
      <Text style={{ marginTop: 8, color: colors.muted, textAlign: 'center' }}>
        {user?.platformRole === 'PLATFORM_OWNER'
          ? 'The platform owner panel is on the web app.'
          : 'Register your shop on the RepairTrack website, or ask your shop admin to reactivate your account.'}
      </Text>
      <Pressable onPress={logout} style={{ marginTop: 24, padding: 12 }}>
        <Text style={{ color: colors.brand, fontWeight: '600' }}>Sign out</Text>
      </Pressable>
    </View>
  );
}

function RootNavigator() {
  const { user, shop, checking } = useAuth();

  if (checking) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  // Which screen shows depends only on the sign-in state, so it switches by itself.
  let screen;
  if (!user) screen = <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />;
  else if (user.mustChangePassword) screen = <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={{ headerShown: false }} />;
  else if (!shop) screen = <Stack.Screen name="NoShop" component={NoShopScreen} options={{ headerShown: false }} />;
  else screen = <Stack.Screen name="Home" component={HomeScreen} options={{ title: 'RepairTrack' }} />;

  return (
    <Stack.Navigator
      screenOptions={{
        headerTintColor: colors.text,
        headerStyle: { backgroundColor: colors.white },
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      {screen}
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
