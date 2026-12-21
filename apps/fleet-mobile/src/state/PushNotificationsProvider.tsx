import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { router, usePathname } from 'expo-router';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors } from '@/constants/theme';
import { getDriverInAppNotifications } from '@/features/driver/driverInAppNotifications';
import {
  clearDriverPlannedAssignmentModalIntent,
  requestDriverPlannedAssignmentModal,
} from '@/features/driver/driverPlannedAssignmentIntent';
import { clearDriverUrgentAssignmentModalIntent, requestDriverUrgentAssignmentModal } from '@/features/driver/driverUrgentAssignmentIntent';
import { useAppServices } from '@/state/AppServicesProvider';
import { useAuth } from '@/state/AuthProvider';
import { useFleet } from '@/state/FleetProvider';
import { useInAppNotifications } from '@/state/InAppNotificationsProvider';
import { useOrders } from '@/state/OrdersProvider';
import { synchronizePushTarget } from '@/state/synchronizePushTarget';
import {
  clearPendingPushEvent,
  loadPendingPushEvent,
  savePendingPushEvent,
} from '@/services/push/pendingPushEventStorage';
import {
  clearPushNotificationPreference,
  completeAndroidChannelMigration,
  deferPushNotificationPermission,
  hasCompletedAndroidChannelMigration,
  loadPushNotificationPreference,
} from '@/services/push/pushNotificationPreferences';
import { presentPushEvent } from '@/services/push/pushEventPresentation';
import { readPushEventData, type PushEventData } from '@/services/push/pushEvent';
import type { FleetUser } from '@project-fleet/shared';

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

type PushPermissionStatus =
  | 'checking'
  | 'prompt'
  | 'deferred'
  | 'denied'
  | 'granted'
  | 'unavailable';
type PushDeliveryStatus = 'idle' | 'registering' | 'registered' | 'error' | 'unavailable';

interface PushNotificationsContextValue {
  deliveryStatus: PushDeliveryStatus;
  openSystemSettings(): Promise<void>;
  permissionStatus: PushPermissionStatus;
  requestPermission(): Promise<void>;
  retryRegistration(): Promise<void>;
}

const PushNotificationsContext = createContext<PushNotificationsContextValue>({
  deliveryStatus: 'unavailable',
  openSystemSettings: async () => undefined,
  permissionStatus: 'unavailable',
  requestPermission: async () => undefined,
  retryRegistration: async () => undefined,
});

export const usePushNotifications = () => useContext(PushNotificationsContext);

const isNativePlatform = () => Platform.OS === 'ios' || Platform.OS === 'android';

const ANDROID_NOTIFICATION_CHANNEL_ID = 'fleet';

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

const permissionStateFor = async (
  permissions: Notifications.NotificationPermissionsStatus,
): Promise<PushPermissionStatus> => {
  if (hasGrantedPushPermission(permissions)) return 'granted';
  if (!(permissions.canAskAgain ?? false)) return 'denied';
  return (await loadPushNotificationPreference()) === 'deferred'
    ? 'deferred'
    : 'prompt';
};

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

const firstResourceId = (event: PushEventData, type: 'order' | 'driver_trip') =>
  event.resources.find((resource) => resource.type === type)?.id ?? null;

const safeRootForRole = (role: FleetUser['role']) => {
  switch (role) {
    case 'driver': return '/(app)/driver?tab=trips';
    case 'logist': return '/(app)/logist?tab=queue';
    case 'dispatcher': return '/(app)/dispatcher';
    case 'admin': return '/(app)/admin';
  }
};

const ensureAndroidChannel = async () => {
  if (Platform.OS !== 'android') return;

  const existingChannel = await Notifications.getNotificationChannelAsync(
    ANDROID_NOTIFICATION_CHANNEL_ID,
  );
  const migrationCompleted = await hasCompletedAndroidChannelMigration();

  // Older builds passed `sound: 'default'`. Expo SDK 57 interprets every
  // explicit string as a bundled custom filename, so Android persisted an
  // unusable custom-sound URI. Channel audio settings are immutable after
  // creation; migrate that legacy variant only once so later user-selected
  // custom sounds and a user-muted channel remain untouched.
  if (!migrationCompleted && existingChannel?.sound === 'custom') {
    await Notifications.deleteNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNEL_ID);
  }

  await Notifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNEL_ID, {
    enableVibrate: true,
    importance: Notifications.AndroidImportance.HIGH,
    name: 'Робочі події',
  });
  await completeAndroidChannelMigration();
};

function PushPermissionPrompt({
  onAllow,
  onDefer,
  visible,
}: {
  onAllow(): void;
  onDefer(): void;
  visible: boolean;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onDefer} transparent visible={visible}>
      <View style={styles.promptBackdrop}>
        <View accessibilityRole="alert" style={styles.promptCard}>
          <Text style={styles.promptTitle}>Увімкнути робочі сповіщення?</Text>
          <Text style={styles.promptText}>
            Отримуйте зміни рейсів, важливі призначення та поломки, коли застосунок у фоні або закритий.
          </Text>
          <Pressable accessibilityRole="button" onPress={onAllow} style={styles.allowButton}>
            <Text style={styles.allowButtonText}>Увімкнути</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onDefer} style={styles.deferButton}>
            <Text style={styles.deferButtonText}>Не зараз</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Global mobile endpoint for the server event-delivery contract. Push only
 * wakes the application up: operational state is reread from REST before
 * cards and modals change. The device is registered only after an explicit
 * OS-level permission decision.
 */
export function PushNotificationsProvider({ children }: { children: ReactNode }) {
  const { config, deviceIdentity, pushDeviceService } = useAppServices();
  const { currentUser } = useAuth();
  const pathname = usePathname();
  const { getOrder, reloadSilently } = useOrders();
  const { refresh: refreshFleet, getNotificationSnapshot, trips } = useFleet();
  const { presentationLifecycle, publishNotification, reserveAuthoritativeAggregation } = useInAppNotifications();
  const deviceIdRef = useRef<string | null>(null);
  const pendingConsumptionRef = useRef<string | null>(null);
  const sessionActiveRef = useRef(true);
  const [startedAt] = useState(() => Date.now());
  const foregroundSinceRef = useRef(startedAt);
  const [permissionStatus, setPermissionStatus] = useState<PushPermissionStatus>('checking');
  const [deliveryStatus, setDeliveryStatus] = useState<PushDeliveryStatus>('idle');

  const rememberEvent = useCallback((eventId: string) => {
    return presentationLifecycle.rememberEvent(eventId);
  }, [presentationLifecycle]);

  useLayoutEffect(() => {
    sessionActiveRef.current = true;
    return () => { sessionActiveRef.current = false; };
  }, []);

  useEffect(() => {
    deviceIdRef.current = null;
    pendingConsumptionRef.current = null;
    clearDriverPlannedAssignmentModalIntent();
    clearDriverUrgentAssignmentModalIntent();
  }, [currentUser?.id]);

  const syncPermissionState = useCallback(async () => {
    if (!currentUser || config.apiMode !== 'http' || !isNativePlatform()) {
      setPermissionStatus('unavailable');
      setDeliveryStatus('unavailable');
      return 'unavailable' as const;
    }

    await ensureAndroidChannel();
    const next = await permissionStateFor(await Notifications.getPermissionsAsync());
    setPermissionStatus(next);
    if (next !== 'granted') setDeliveryStatus('idle');
    return next;
  }, [config.apiMode, currentUser]);

  const resync = useCallback(async (event: PushEventData) => {
    if (!currentUser) return { accessible: false, order: null };

    if (currentUser.role === 'driver') {
      await refreshFleet();
      const snapshot = getNotificationSnapshot();
      const tripId = firstResourceId(event, 'driver_trip');
      const orderId = firstResourceId(event, 'order');
      const accessible = snapshot !== null && (!tripId && !orderId
        || event.notification?.kind === 'order_cancelled'
        || snapshot.trips.some((trip) => trip.id === tripId || trip.orderId === orderId));
      return { accessible, order: null };
    }

    const orderId = firstResourceId(event, 'order');
    const [, order] = await Promise.all([
      reloadSilently(),
      orderId ? getOrder(orderId).catch(() => null) : Promise.resolve(null),
    ]);
    if (!orderId) return { accessible: true, order: null };
    return { accessible: order !== null, order };
  }, [currentUser, getNotificationSnapshot, getOrder, refreshFleet, reloadSilently]);

  const openResponseTarget = useCallback(async (event: PushEventData) => {
    if (!currentUser || AppState.currentState !== 'active') {
      await savePendingPushEvent(event, currentUser?.id ?? null);
      return false;
    }

    // Reserve the presentation boundary before REST can emit a fallback with
    // a different ID. Navigation remains independent of alert deduplication.
    const synchronized = await synchronizePushTarget(presentationLifecycle, () => resync(event))
      .catch(() => ({ accessible: false, order: null }));
    if (!sessionActiveRef.current) return false;
    if (AppState.currentState !== 'active') {
      await savePendingPushEvent(event, currentUser.id);
      return false;
    }
    if (synchronized.accessible && currentUser.role === 'driver'
      && event.notification?.kind === 'urgent_assignment_offered') {
      // REST already supplies the pending offer to the mounted workspace.
      // Never push a second driver screen with its own modal and audio player.
      requestDriverUrgentAssignmentModal(firstResourceId(event, 'driver_trip') ?? 'pending');
      return true;
    }
    const plannedDriverTripId = currentUser.role === 'driver'
      && event.notification?.kind === 'planned_assignment_created'
      ? firstResourceId(event, 'driver_trip')
      : null;
    // A driver is already in the only driver workspace. Opening the newly
    // assigned planned trip in place avoids a redundant router transition
    // before the details modal is shown.
    if (synchronized.accessible && plannedDriverTripId) {
      requestDriverPlannedAssignmentModal(plannedDriverTripId);
      return true;
    }
    const presentation = presentPushEvent(currentUser.role, event);
    if (!synchronized.accessible || !presentation?.target) {
      router.replace(safeRootForRole(currentUser.role) as never);
      return true;
    }
    router.push(presentation.target.href as never);
    return true;
  }, [currentUser, presentationLifecycle, resync]);

  const handleNotification = useCallback(async (
    notification: Notifications.Notification,
    source: 'foreground' | 'response',
  ) => {
    const event = readPushEventData(notification.request.content.data);
    if (!event || !sessionActiveRef.current) return;

    if (source === 'response') {
      if (!rememberEvent(`response:${event.eventId}`)) return;
      rememberEvent(`received:${event.eventId}`);
      pendingConsumptionRef.current = event.eventId;
      const opened = await openResponseTarget(event);
      if (!opened) pendingConsumptionRef.current = null;
      return;
    }
    if (!rememberEvent(`received:${event.eventId}`)) return;
    if (!currentUser) return;
    const waitingOrderId = pathname.match(/^\/logist\/orders\/([^/]+)\/waiting$/)?.[1];
    const urgentWaitingOwnsResponse = currentUser.role === 'logist'
      && waitingOrderId !== undefined
      && event.resources.some((resource) => resource.type === 'order' && resource.id === decodeURIComponent(waitingOrderId))
      && ['urgent_assignment_accepted', 'driver_rejected', 'driver_confirmation_timeout']
        .includes(event.notification?.kind ?? '');

    // A receive callback can arrive late after background delivery. It is not
    // evidence of a new foreground event and must not create another alert.
    if (AppState.currentState !== 'active' || notification.date < foregroundSinceRef.current) return;
    const receivedDuringBaseline = !presentationLifecycle.canPresent;
    if (receivedDuringBaseline && !(await presentationLifecycle.waitUntilReady())) return;
    if (!sessionActiveRef.current) return;

    const isAggregateBreakdown = event.notification?.kind === 'vehicle_breakdown_affected_orders';
    const presentsDriverCancellation = currentUser.role === 'driver'
      && event.notification?.kind === 'order_cancelled';
    const driverOrderNumbersById = new Map<string, string>();
    const driverAssignmentIdsByOrderId = new Map<string, string>();
    if (presentsDriverCancellation) {
      for (const resource of event.resources) {
        if (resource.type !== 'order') continue;
        const trip = trips.find((candidate) => candidate.orderId === resource.id);
        if (trip) driverOrderNumbersById.set(resource.id, trip.orderNumber);
        if (trip?.assignmentId) driverAssignmentIdsByOrderId.set(resource.id, trip.assignmentId);
      }
    }
    const presentsAggregateBreakdown = isAggregateBreakdown
      && (
        currentUser.role === 'logist'
        || currentUser.role === 'dispatcher'
        || currentUser.role === 'admin'
      );
    const notificationCopy = {
      body: notification.request.content.body,
      title: notification.request.content.title,
    };
    const initialAggregatePresentation = presentsAggregateBreakdown
      ? presentPushEvent(currentUser.role, event, notificationCopy)
      : null;
    if (initialAggregatePresentation) reserveAuthoritativeAggregation(initialAggregatePresentation);

    const synchronized = await (receivedDuringBaseline
      ? presentationLifecycle.runSilently(() => resync(event))
      : resync(event)).catch(() => ({ accessible: false, order: null }));
    if (!sessionActiveRef.current) return;
    const orderNumbersById = synchronized.order
      ? new Map([[synchronized.order.id, synchronized.order.orderNumber]])
      : undefined;
    const aggregatePresentation = presentsAggregateBreakdown
      ? presentPushEvent(currentUser.role, event, { ...notificationCopy, orderNumbersById })
      : null;

    // Most foreground notices are emitted from refreshed projections. Order
    // cancellation is delivered directly to the driver because REST removes
    // the closed assignment and its order number from the active trip list.
    // Aggregate breakdown is also direct so it can suppress per-order copies.
    if (aggregatePresentation) {
      publishNotification(aggregatePresentation);
      return;
    }
    if (presentsDriverCancellation) {
      const presentation = presentPushEvent(currentUser.role, event, {
        orderNumbersById: driverOrderNumbersById,
        assignmentIdsByOrderId: driverAssignmentIdsByOrderId,
      });
      if (presentation) publishNotification(presentation);
      return;
    }
    if (currentUser.role === 'admin') {
      const presentation = presentPushEvent(currentUser.role, event, notificationCopy);
      if (presentation) publishNotification(presentation);
      return;
    }
    // An event received while the initial/resume baseline was loading is new
    // foreground work. Its change may already be inside that baseline.
    if (receivedDuringBaseline && !urgentWaitingOwnsResponse
      && event.notification?.kind !== 'urgent_assignment_offered'
      && event.notification?.kind !== 'assignment_conflict') {
      let presentation = presentPushEvent(currentUser.role, event, notificationCopy);
      if (presentation && currentUser.role === 'driver' && event.notification?.kind === 'planned_assignment_created') {
        const snapshot = getNotificationSnapshot();
        const planned = snapshot && getDriverInAppNotifications(
          { ...snapshot, trips: [] }, snapshot, currentUser.id,
        ).find((candidate) => candidate.target?.inPlaceDriverPlannedTripId
          && event.resources.some((resource) => resource.type === 'driver_trip'
            && resource.id === candidate.target?.inPlaceDriverPlannedTripId));
        if (planned) presentation = { ...presentation, id: planned.id, target: planned.target };
      }
      if (presentation) publishNotification(presentation);
    }
  }, [currentUser, getNotificationSnapshot, openResponseTarget, pathname, presentationLifecycle, publishNotification, rememberEvent, reserveAuthoritativeAggregation, resync, trips]);

  const registerDevice = useCallback(async () => {
    if (!currentUser || !pushDeviceService || permissionStatus !== 'granted' || !isNativePlatform()) return;

    const projectId = config.expoProjectId ?? expoProjectIdFromConstants();
    if (!projectId) {
      setDeliveryStatus('error');
      return;
    }

    setDeliveryStatus('registering');
    try {
      await ensureAndroidChannel();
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
      });
      setDeliveryStatus('registered');
    } catch {
      setDeliveryStatus('error');
    }
  }, [config.expoProjectId, currentUser, deviceIdentity, permissionStatus, pushDeviceService]);

  const requestPermission = useCallback(async () => {
    if (!currentUser || config.apiMode !== 'http' || !isNativePlatform()) return;

    try {
      await ensureAndroidChannel();
      const current = await Notifications.getPermissionsAsync();
      const result = hasGrantedPushPermission(current)
        ? current
        : await Notifications.requestPermissionsAsync();
      const next = await permissionStateFor(result);
      setPermissionStatus(next);
      if (next === 'granted') {
        await clearPushNotificationPreference();
      }
    } catch {
      setDeliveryStatus('error');
      return;
    }
  }, [config.apiMode, currentUser]);

  const deferPermission = useCallback(() => {
    void deferPushNotificationPermission();
    setPermissionStatus('deferred');
  }, []);

  const openSystemSettings = useCallback(async () => {
    await Linking.openSettings().catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void syncPermissionState().catch(() => {
        setPermissionStatus('unavailable');
        setDeliveryStatus('unavailable');
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [syncPermissionState]);

  useEffect(() => {
    if (permissionStatus !== 'granted') return undefined;
    const timer = setTimeout(() => void registerDevice(), 0);
    return () => clearTimeout(timer);
  }, [permissionStatus, registerDevice]);

  useEffect(() => {
    if (config.apiMode !== 'http' || !isNativePlatform()) return undefined;

    const received = Notifications.addNotificationReceivedListener((notification) => {
      void handleNotification(notification, 'foreground').catch(() => undefined);
    });
    const handleResponse = (notification: Notifications.Notification) => {
      // Clear synchronously so a rerender or a new account cannot reread the
      // old native response while its REST request is still in flight.
      Notifications.clearLastNotificationResponse();
      void handleNotification(notification, 'response').catch(() => undefined);
    };
    const response = Notifications.addNotificationResponseReceivedListener(({ notification }) => {
      handleResponse(notification);
    });
    const lastResponse = Notifications.getLastNotificationResponse();
    if (lastResponse?.notification) handleResponse(lastResponse.notification);

    return () => {
      received.remove();
      response.remove();
    };
  }, [config.apiMode, currentUser, handleNotification]);

  useEffect(() => {
    if (config.apiMode !== 'http' || !isNativePlatform()) return undefined;
    const rememberPresented = () => {
      // This is a snapshot of notifications still in the notification center,
      // not a complete display/read receipt. Baseline catch-up handles removal.
      void Notifications.getPresentedNotificationsAsync().then((notifications) => {
        if (!sessionActiveRef.current) return;
        for (const notification of notifications) {
          const event = readPushEventData(notification.request.content.data);
          if (event) rememberEvent(`received:${event.eventId}`);
        }
      }).catch(() => undefined);
    };
    rememberPresented();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      foregroundSinceRef.current = Date.now();
      rememberPresented();
    });
    return () => subscription.remove();
  }, [config.apiMode, rememberEvent]);

  useEffect(() => {
    if (!currentUser || config.apiMode !== 'http' || !isNativePlatform()) return;

    let cancelled = false;
    const consumePending = () => {
      if (AppState.currentState !== 'active') return;
      void loadPendingPushEvent(currentUser.id).then(async (event) => {
        if (!event || cancelled || pendingConsumptionRef.current === event.eventId) return;
        pendingConsumptionRef.current = event.eventId;
        const opened = await openResponseTarget(event);
        if (opened) await clearPendingPushEvent();
        else pendingConsumptionRef.current = null;
      }).catch(() => undefined);
    };
    consumePending();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') consumePending();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [config.apiMode, currentUser, openResponseTarget]);

  useEffect(() => {
    if (!currentUser || config.apiMode !== 'http' || !pushDeviceService || !isNativePlatform()) {
      return undefined;
    }

    let cancelled = false;
    const tokenListener = Notifications.addPushTokenListener((token) => {
      const deviceId = deviceIdRef.current;
      if (!deviceId || cancelled || permissionStatus !== 'granted') return;
      void deviceIdentity.getDeviceInfo().then(({ installationId: _installationId, ...device }) =>
        pushDeviceService.updateToken(deviceId, {
          ...device,
          pushProvider: 'expo',
          pushToken: token.data,
        }, Crypto.randomUUID()),
      ).then(() => setDeliveryStatus('registered')).catch(() => setDeliveryStatus('error'));
    });

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || cancelled) return;
      void syncPermissionState().then((nextPermission) => {
        if (nextPermission !== 'granted') return;
        const deviceId = deviceIdRef.current;
        if (!deviceId) return registerDevice();
        return deviceIdentity.getDeviceInfo().then((device) => pushDeviceService.heartbeat(deviceId, {
          appVersion: device.appVersion,
          buildNumber: device.buildNumber,
          pushStatus: 'registered',
        })).then(() => setDeliveryStatus('registered'));
      }).catch(() => setDeliveryStatus('error'));
    });

    return () => {
      cancelled = true;
      tokenListener.remove();
      appStateSubscription.remove();
    };
  }, [config.apiMode, currentUser, deviceIdentity, permissionStatus, pushDeviceService, registerDevice, syncPermissionState]);

  const contextValue = useMemo<PushNotificationsContextValue>(() => ({
    deliveryStatus,
    openSystemSettings,
    permissionStatus,
    requestPermission,
    retryRegistration: registerDevice,
  }), [
    deliveryStatus,
    openSystemSettings,
    permissionStatus,
    registerDevice,
    requestPermission,
  ]);

  return (
    <PushNotificationsContext.Provider value={contextValue}>
      {children}
      <PushPermissionPrompt
        onAllow={() => void requestPermission()}
        onDefer={deferPermission}
        visible={currentUser !== null && permissionStatus === 'prompt'}
      />
    </PushNotificationsContext.Provider>
  );
}

const styles = StyleSheet.create({
  allowButton: { alignItems: 'center', borderRadius: 15, backgroundColor: colors.primary, marginTop: 20, minHeight: 50, justifyContent: 'center' },
  allowButtonText: { color: colors.onPrimary, fontSize: 16, fontWeight: '800' },
  deferButton: { alignItems: 'center', marginTop: 8, minHeight: 44, justifyContent: 'center' },
  deferButtonText: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  promptBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.backdrop, padding: 22 },
  promptCard: { width: '100%', maxWidth: 420, borderRadius: 24, backgroundColor: colors.surface, padding: 22 },
  promptText: { marginTop: 9, color: colors.textSecondary, fontSize: 15, fontWeight: '600', lineHeight: 22 },
  promptTitle: { color: colors.text, fontSize: 21, fontWeight: '800', lineHeight: 27 },
});
