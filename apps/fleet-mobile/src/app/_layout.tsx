import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FleetErrorNotification } from '@/components/FleetErrorNotification';
import { FleetProvider } from '@/state/FleetProvider';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <FleetProvider>
        <Stack screenOptions={{ headerShown: false }} />
        <StatusBar style="dark" />
        <FleetErrorNotification />
      </FleetProvider>
    </SafeAreaProvider>
  );
}
