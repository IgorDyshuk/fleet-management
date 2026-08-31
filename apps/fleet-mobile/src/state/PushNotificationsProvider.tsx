import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { AppState, Platform } from 'react-native';

import { useAppServices } from '@/state/AppServicesProvider';
import { requestDriverPlannedAssignmentModal } from '@/features/driver/driverPlannedAssignmentIntent';
import { useAuth } from '@/state/AuthProvider';
import { useFleet } from '@/state/FleetProvider';
import { useInAppNotifications } from '@/state/InAppNotificationsProvider';
import { useOrders } from '@/state/OrdersProvider';
import { presentPushEvent } from '@/services/push/pushEventPresentation';
import { readPushEventData, type PushEventData } from '@/services/push/pushEvent';

Notifications.setNotificationHandler({
  // When the app is open, the existing Fleet banner is clearer and avoids a
  // second OS banner. Background and terminated delivery remain system push.
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: false,
    shouldShowList: false,
  }),
});

const isNativePlatform = () => Platform.OS === 'ios' || Platform.OS === 'android';

const hasGrantedPushPermission = (
  permissions: Notifications.NotificationPermissionsStatus,
) => permissions.granted || (
  Platform.OS === 'ios'
  && (
    permissions.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED
    || permissions.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    || permissions.ios?.status === Notifications.IosAuthorizationStatus.EPHEMERAL
  )
);

const expoProjectIdFromConstants = () => {
  const expoExtra = Constants.expoConfig?.extra;
  const easFromExtra = expoExtra && typeof expoExtra.eas === 'object' && expoExtra.eas !== null
    ? (expoExtra.eas as Record<string, unknown>).projectId
    : null;
  return typeof Constants.easConfig?.projectId === 'string'
    ? Constants.easConfig.projectId
    : typeof easFromExtra === 'string'
      ? easFromExtra
      : null;
};

const firstOrderId = (event: PushEventData) =>
  event.resources.find((resource) => resource.type === 'order')?.id ?? null;


const firstDriverTripId = (event: PushEventData) =>
  event.resources.find((resource) => resource.type === 'driver_trip')?.id ?? null;
/**
 * Global mobile endpoint for the server event-delivery contract. Push only
 * wakes the application up: operational state is reread from REST before
 * cards and modals change. An authoritative aggregate can reserve its incident
 * before that resync so its order-level projection cannot create a duplicate.
 */
export function PushNotificationsProvider({ children }: { children: ReactNode }) {
  const { config, deviceIdentity, pushDeviceService } = useAppServices();
  const { currentUser } = useAuth();
  const { getOrder, reloadSilently } = useOrders();
  const { refresh: refreshFleet } = useFleet();
  const { publishNotification, reserveAuthoritativeAggregation } = useInAppNotifications();
  const deviceIdRef = useRef<string | null>(null);
  const handledEventIdsRef = useRef(new Set<string>());

  const rememberEvent = useCallback((eventId: string) => {
    const ids = handledEventIdsRef.current;
    if (ids.has(eventId)) return false;
    ids.add(eventId);
    // Retain a bounded in-memory history for the authenticated session. Server
    // delivery is at-least-once, while a relaunch performs a normal bootstrap.
    if (ids.size > 512) {
      const oldest = ids.values().next().value;
      if (oldest) ids.delete(oldest);
    }
    return true;
  }, []);

  useEffect(() => {
    deviceIdRef.current = null;
    handledEventIdsRef.current.clear();
  }, [currentUser?.id]);

  const resync = useCallback(async (event: PushEventData) => {
    if (!currentUser) return null;

    if (currentUser.role === 'driver') {
      await refreshFleet();
      return null;
    }

    // The list is first refreshed for moves between tabs/queues, then the
    // event's canonical order detail is fetched for fields omitted by compact
    // list projections. A missing/forbidden resource is covered by the list.
    await reloadSilently();
    const orderId = firstOrderId(event);
    if (orderId) {
      return getOrder(orderId).catch(() => null);
    }
    return null;
  }, [currentUser, getOrder, refreshFleet, reloadSilently]);

  const handleNotification = useCallback(async (
    notification: Notifications.Notification,
    source: 'foreground' | 'response',
  ) => {
    const event = readPushEventData(notification.request.content.data);
    if (!event || !rememberEvent(event.eventId)) return;

    const isAggregateBreakdown = event.notification?.kind
      === 'vehicle_breakdown_affected_orders';
    const presentsAggregateBreakdown = isAggregateBreakdown
      && currentUser !== null
      && (
        currentUser.role === 'logist'
        || currentUser.role === 'dispatcher'
        || currentUser.role === 'admin'
      );
    const notificationCopy = {
      body: notification.request.content.body,
      title: notification.request.content.title,
    };
    const initialAggregatePresentation = source === 'foreground' && presentsAggregateBreakdown && currentUser
      ? presentPushEvent(currentUser.role, event, {
          ...notificationCopy,
        })
      : null;
    if (initialAggregatePresentation) {
      reserveAuthoritativeAggregation(initialAggregatePresentation);
    }

    const synchronizedOrder = await resync(event).catch(() => null);
    if (!currentUser) return;

    const orderNumbersById = synchronizedOrder
      ? new Map([[synchronizedOrder.id, synchronizedOrder.orderNumber]])
      : undefined;
    const aggregatePresentation = source === 'foreground' && presentsAggregateBreakdown
      ? presentPushEvent(currentUser.role, event, {
          ...notificationCopy,
          orderNumbersById,
        })
      : null;

    if (source === 'response') {
      const presentation = presentPushEvent(currentUser.role, event);
      const plannedDriverTripId = currentUser.role === 'driver'
        && event.notification?.kind === 'planned_assignment_created'
        ? firstDriverTripId(event)
        : null;
      if (plannedDriverTripId) {
        requestDriverPlannedAssignmentModal(plannedDriverTripId);
        return;
      }

      if (presentation?.target) {
        router.push(presentation.target.href as never);
      }
      return;
    }

    // Driver, logist and dispatcher foreground notices remain derived from
    // their refreshed projections. That keeps notification rules identical
    // for polling and Expo delivery, and avoids a second banner for one event.
    // The aggregate breakdown event is the final description of one vehicle
    // incident for every management role. Presenting it directly lets the
    // shared collapse buffer replace partial REST candidates (0, then 1, then
    // N orders) before anything is shown. Per-order refresh events still own
    // card state, but never create extra alerts for the same incident.
    if (aggregatePresentation) {
      publishNotification(aggregatePresentation);
      return;
    }

    if (currentUser.role === 'admin') {
      const presentation = presentPushEvent(currentUser.role, event, {
        body: notification.request.content.body,
        title: notification.request.content.title,
      });
      if (presentation) publishNotification(presentation);
    }
  }, [
    currentUser,
    publishNotification,
    rememberEvent,
    reserveAuthoritativeAggregation,
    resync,
  ]);

  useEffect(() => {
    if (!currentUser || config.apiMode !== 'http' || !isNativePlatform()) {
      return undefined;
    }

    const received = Notifications.addNotificationReceivedListener((notification) => {
      void handleNotification(notification, 'foreground');
    });
    const response = Notifications.addNotificationResponseReceivedListener(({ notification }) => {
      void handleNotification(notification, 'response');
    });
    void Notifications.getLastNotificationResponseAsync().then((lastResponse) => {
      if (lastResponse?.notification) {
        return handleNotification(lastResponse.notification, 'response');
      }
      return undefined;
    }).catch(() => undefined);

    return () => {
      received.remove();
      response.remove();
    };
  }, [config.apiMode, currentUser, handleNotification]);

  const registerDevice = useCallback(async () => {
    if (!currentUser || !pushDeviceService || !isNativePlatform()) return;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('fleet', {
        importance: Notifications.AndroidImportance.HIGH,
        name: 'Робочі події',
      });
    }

    let permissions = await Notifications.getPermissionsAsync();
    if (!hasGrantedPushPermission(permissions)) {
      permissions = await Notifications.requestPermissionsAsync();
    }
    if (!hasGrantedPushPermission(permissions)) return;

    const projectId = config.expoProjectId ?? expoProjectIdFromConstants();
    if (!projectId) return;

    const [device, token] = await Promise.all([
      deviceIdentity.getDeviceInfo(),
      Notifications.getExpoPushTokenAsync({ projectId }),
    ]);
    const registered = await pushDeviceService.register({
      ...device,
      pushProvider: 'expo',
      pushToken: token.data,
    });
    deviceIdRef.current = registered.id;
    await pushDeviceService.heartbeat(registered.id, {
      appVersion: device.appVersion,
      buildNumber: device.buildNumber,
      pushStatus: 'registered',
    }).catch(() => undefined);
  }, [config.expoProjectId, currentUser, deviceIdentity, pushDeviceService]);

  useEffect(() => {
    if (!currentUser || config.apiMode !== 'http' || !pushDeviceService || !isNativePlatform()) {
      return undefined;
    }

    let cancelled = false;
    void registerDevice().catch(() => undefined);
    const tokenListener = Notifications.addPushTokenListener((token) => {
      const deviceId = deviceIdRef.current;
      if (!deviceId || cancelled) return;
      void deviceIdentity.getDeviceInfo().then(({ installationId: _installationId, ...device }) => pushDeviceService.updateToken(
        deviceId,
        {
          ...device,
          pushProvider: 'expo',
          pushToken: token.data,
        },
        Crypto.randomUUID(),
      )).catch(() => undefined);
    });

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      const deviceId = deviceIdRef.current;
      if (state !== 'active' || !deviceId || cancelled) return;
      void deviceIdentity.getDeviceInfo().then((device) => pushDeviceService.heartbeat(
        deviceId,
        {
          appVersion: device.appVersion,
          buildNumber: device.buildNumber,
          pushStatus: 'registered',
        },
      )).catch(() => undefined);
    });

    return () => {
      cancelled = true;
      tokenListener.remove();
      appStateSubscription.remove();
    };
  }, [config.apiMode, currentUser, deviceIdentity, pushDeviceService, registerDevice]);

  return children;
}
