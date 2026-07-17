import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FleetErrorNotification } from '@/components/FleetErrorNotification';
import { APP_SCREEN_TRANSITION_OPTIONS } from '@/constants/motion';
import { FleetProvider } from '@/state/FleetProvider';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <FleetProvider>
        <Stack
          screenOptions={{
            ...APP_SCREEN_TRANSITION_OPTIONS,
            headerShown: false,
          }}
        >
          <Stack.Screen
            name="index"
            options={{ animationTypeForReplace: 'pop' }}
          />
          <Stack.Screen
            name="driver"
            options={{ animationTypeForReplace: 'push' }}
          />
          <Stack.Screen
            name="logist"
            options={{ animationTypeForReplace: 'push' }}
          />
        </Stack>
        <StatusBar style="dark" />
        <FleetErrorNotification />
      </FleetProvider>
    </SafeAreaProvider>
  );
}
