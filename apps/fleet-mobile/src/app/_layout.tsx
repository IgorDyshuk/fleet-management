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
import { InAppNotificationsProvider } from '@/state/InAppNotificationsProvider';
import { InAppSoundProvider } from '@/state/InAppSoundProvider';
import { RealtimeProvider } from '@/state/RealtimeProvider';
import { UserHistoryProvider } from '@/state/UserHistoryProvider';
import { VehicleHistoryProvider } from '@/state/VehicleHistoryProvider';
import { OrdersProvider } from '@/state/OrdersProvider';
import { PushNotificationsProvider } from '@/state/PushNotificationsProvider';
import { VehicleBreakdownNotificationsProvider } from '@/state/VehicleBreakdownNotificationsProvider';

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
            <RealtimeProvider><InAppSoundProvider>
              <InAppNotificationsProvider>
                <OrdersProvider service={appServices.ordersService}>
                  <UserHistoryProvider><VehicleHistoryProvider>
                    <FleetProvider service={appServices.driverService}>
                      <VehicleBreakdownNotificationsProvider>
                        <PushNotificationsProvider>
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
                        </PushNotificationsProvider>
                      </VehicleBreakdownNotificationsProvider>
                    </FleetProvider>
                  </VehicleHistoryProvider></UserHistoryProvider>
                </OrdersProvider>
              </InAppNotificationsProvider>
            </InAppSoundProvider></RealtimeProvider>
          </AuthProvider>
        </AppErrorProvider>
      </AppServicesProvider>
    </SafeAreaProvider>
  );
}
