import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FleetErrorNotification } from '@/components/FleetErrorNotification';
import { APP_SCREEN_TRANSITION_OPTIONS } from '@/constants/motion';
import { createAppServices } from '@/services/composition/createAppServices';
import { AuthProvider } from '@/state/AuthProvider';
import { AppServicesProvider } from '@/state/AppServicesProvider';
import { AppErrorProvider } from '@/state/AppErrorProvider';
import { FleetProvider } from '@/state/FleetProvider';
import { OrdersProvider } from '@/state/OrdersProvider';

const appServices = createAppServices();

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppServicesProvider services={appServices}>
        <AppErrorProvider>
          <AuthProvider
            authService={appServices.authService}
            demoLoginCatalog={appServices.demoLoginCatalog}
            deviceIdentity={appServices.deviceIdentity}
          >
            <OrdersProvider service={appServices.ordersService}>
              <FleetProvider service={appServices.driverService}>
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
                    name="(auth)"
                    options={{ animationTypeForReplace: 'push' }}
                  />
                  <Stack.Screen
                    name="(app)"
                    options={{ animationTypeForReplace: 'push' }}
                  />
                </Stack>
                <StatusBar style="dark" />
                <FleetErrorNotification />
              </FleetProvider>
            </OrdersProvider>
          </AuthProvider>
        </AppErrorProvider>
      </AppServicesProvider>
    </SafeAreaProvider>
  );
}
