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
import { AppState } from 'react-native';

import { useAuth } from './AuthProvider';
import { NotificationPresentationLifecycle } from './notificationPresentationLifecycle';
import { InAppNotificationSound } from './InAppNotificationSound';
import {
  InAppNotificationQueue,
  isSameNotificationIncident,
  type InAppNotification,
} from './inAppNotificationQueue';

interface InAppNotificationsContextValue {
  presentationLifecycle: NotificationPresentationLifecycle;
  consumeNotification(notificationId: string): void;
  activeNotification: InAppNotification | null;
  dismissNotification(notificationId?: string): void;
  publishNotification(notification: InAppNotification): boolean;
  reserveAuthoritativeAggregation(notification: InAppNotification): void;
}

const InAppNotificationsContext =
  createContext<InAppNotificationsContextValue | null>(null);

const AGGREGATED_INCIDENT_SETTLE_MS = 3_000;
const SECONDARY_NOTIFICATION_SETTLE_MS = 4_000;
const DELIVERED_INCIDENT_SUPPRESSION_MS = 30_000;

interface PendingAggregatedNotification {
  generation: number;
  notification: InAppNotification;
  timer: ReturnType<typeof setTimeout>;
}

interface IncidentPresentationReceipt {
  aggregation: NonNullable<InAppNotification['aggregation']>;
  at: number;
}

/**
 * Presentation-only foreground delivery. Domain code creates a notification
 * after receiving an updated server/mock projection; this provider handles
 * ordering and duplicate suppression without owning business state.
 */
export function InAppNotificationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { currentUser } = useAuth();

  return (
    <InAppNotificationsSession
      key={JSON.stringify([currentUser?.id ?? null, currentUser?.role ?? null])}
    >
      {children}
    </InAppNotificationsSession>
  );
}

function InAppNotificationsSession({ children }: { children: ReactNode }) {
  const [presentationLifecycle] = useState(() => new NotificationPresentationLifecycle(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  ));
  const queueRef = useRef(new InAppNotificationQueue());
  const pendingAggregationsRef = useRef(new Map<string, PendingAggregatedNotification>());
  const pendingSecondaryNotificationsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const deliveredAggregationsRef = useRef(new Map<string, IncidentPresentationReceipt>());
  const reservedAuthoritativeAggregationsRef = useRef(new Map<string, IncidentPresentationReceipt>());
  const reservedAuthoritativeOrderIdsRef = useRef(new Map<string, IncidentPresentationReceipt>());
  const [activeNotification, setActiveNotification] =
    useState<InAppNotification | null>(null);
  const consumeNotification = useCallback((notificationId: string) => {
    queueRef.current.remember(notificationId);
  }, []);

  const publishImmediately = useCallback((notification: InAppNotification) => {
    if (!presentationLifecycle.canPresent) return false;
    const wasPublished = queueRef.current.publish(notification);
    if (wasPublished) {
      setActiveNotification(queueRef.current.getActive());
    }
    return wasPublished;
  }, [presentationLifecycle]);

  const flushAggregatedNotification = useCallback((key: string) => {
    const pending = pendingAggregationsRef.current.get(key);
    if (!pending) return false;
    clearTimeout(pending.timer);
    pendingAggregationsRef.current.delete(key);
    if (pending.generation !== presentationLifecycle.generation || !presentationLifecycle.canPresent) return false;
    if (pending.notification.aggregation) {
      deliveredAggregationsRef.current.set(key, { aggregation: pending.notification.aggregation, at: Date.now() });
    }
    return publishImmediately(pending.notification);
  }, [presentationLifecycle, publishImmediately]);

  const reserveAuthoritativeAggregation = useCallback((notification: InAppNotification) => {
    const aggregation = notification.aggregation;
    if (!aggregation?.authoritative) return;

    const receipt = { aggregation, at: Date.now() };
    reservedAuthoritativeAggregationsRef.current.set(aggregation.key, receipt);
    for (const orderId of aggregation.affectedOrderIds ?? []) {
      reservedAuthoritativeOrderIdsRef.current.set(orderId, receipt);
    }
  }, []);

  const isReservedByAuthoritativeAggregation = useCallback((
    notification: InAppNotification,
  ) => {
    const aggregation = notification.aggregation;
    if (!aggregation || aggregation.authoritative) return false;
    const now = Date.now();
    const reservedAt = reservedAuthoritativeAggregationsRef.current.get(aggregation.key);
    if (reservedAt !== undefined) {
      if (now - reservedAt.at < DELIVERED_INCIDENT_SUPPRESSION_MS
        && isSameNotificationIncident(aggregation, reservedAt.aggregation)) return true;
      reservedAuthoritativeAggregationsRef.current.delete(aggregation.key);
    }
    return (aggregation.affectedOrderIds ?? []).some((orderId) => {
      const orderReservedAt = reservedAuthoritativeOrderIdsRef.current.get(orderId);
      if (orderReservedAt === undefined) return false;
      if (now - orderReservedAt.at < DELIVERED_INCIDENT_SUPPRESSION_MS
        && isSameNotificationIncident(aggregation, orderReservedAt.aggregation)) return true;
      reservedAuthoritativeOrderIdsRef.current.delete(orderId);
      return false;
    });
  }, []);

  const publishNotification = useCallback((notification: InAppNotification) => {
    if (!presentationLifecycle.canPresent) {
      // Due reminders are generated repeatedly by the local clock/projection.
      if (notification.id.startsWith('driver:trip-reminder:')) consumeNotification(notification.id);
      return false;
    }
    if (notification.presentationPriority === 'secondary') {
      if (pendingSecondaryNotificationsRef.current.has(notification.id)) return false;
      const generation = presentationLifecycle.generation;
      const timer = setTimeout(() => {
        pendingSecondaryNotificationsRef.current.delete(notification.id);
        if (generation !== presentationLifecycle.generation) return;
        publishImmediately(notification);
      }, SECONDARY_NOTIFICATION_SETTLE_MS);
      pendingSecondaryNotificationsRef.current.set(notification.id, timer);
      return true;
    }

    const aggregation = notification.aggregation;
    if (isReservedByAuthoritativeAggregation(notification)) return false;
    if (!aggregation) return publishImmediately(notification);

    const deliveredAt = deliveredAggregationsRef.current.get(aggregation.key);
    if (
      deliveredAt !== undefined
      && Date.now() - deliveredAt.at < DELIVERED_INCIDENT_SUPPRESSION_MS
      && isSameNotificationIncident(aggregation, deliveredAt.aggregation)
    ) {
      return false;
    }
    if (deliveredAt !== undefined) {
      deliveredAggregationsRef.current.delete(aggregation.key);
    }

    let pending = pendingAggregationsRef.current.get(aggregation.key);
    if (pending?.notification.aggregation
      && !isSameNotificationIncident(aggregation, pending.notification.aggregation)) {
      flushAggregatedNotification(aggregation.key);
      pending = undefined;
    }
    const pendingAggregation = pending?.notification.aggregation;
    const shouldReplace = !pending
      || aggregation.authoritative === true
      || (
        pendingAggregation?.authoritative !== true
        && aggregation.affectedOrderCount > (pendingAggregation?.affectedOrderCount ?? -1)
      );

    if (pending) clearTimeout(pending.timer);
    const selected = shouldReplace ? notification : pending?.notification ?? notification;
    const timer = setTimeout(
      () => flushAggregatedNotification(aggregation.key),
      AGGREGATED_INCIDENT_SETTLE_MS,
    );
    pendingAggregationsRef.current.set(aggregation.key, {
      generation: presentationLifecycle.generation,
      notification: selected,
      timer,
    });

    // The backend aggregate already contains the final order set. It can be
    // delivered immediately and suppresses later list/detail fallbacks.
    if (selected.aggregation?.authoritative) {
      return flushAggregatedNotification(aggregation.key);
    }
    return true;
  }, [consumeNotification, flushAggregatedNotification, isReservedByAuthoritativeAggregation, presentationLifecycle, publishImmediately]);

  useLayoutEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const synchronize = () => {
      if (retryTimer) clearTimeout(retryTimer);
      if (AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      void presentationLifecycle.resume().then((ready) => {
        if (!ready && !cancelled && AppState.currentState === 'active') {
          retryTimer = setTimeout(synchronize, 5_000);
        }
      });
    };
    // Run after descendants have registered their layout-effect synchronizers.
    retryTimer = setTimeout(synchronize, 0);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        synchronize();
        return;
      }
      if (state !== 'background' && state !== 'inactive') return;
      presentationLifecycle.suspend();
      if (retryTimer) clearTimeout(retryTimer);
      for (const pending of pendingAggregationsRef.current.values()) clearTimeout(pending.timer);
      for (const timer of pendingSecondaryNotificationsRef.current.values()) clearTimeout(timer);
      pendingAggregationsRef.current.clear();
      pendingSecondaryNotificationsRef.current.clear();
      deliveredAggregationsRef.current.clear();
      reservedAuthoritativeAggregationsRef.current.clear();
      reservedAuthoritativeOrderIdsRef.current.clear();
      queueRef.current.clearPresentation();
      setActiveNotification(null);
    });
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      subscription.remove();
      presentationLifecycle.dispose();
    };
  }, [presentationLifecycle]);

  useEffect(() => () => {
    for (const pending of pendingAggregationsRef.current.values()) {
      clearTimeout(pending.timer);
    }
    for (const timer of pendingSecondaryNotificationsRef.current.values()) {
      clearTimeout(timer);
    }
    pendingAggregationsRef.current.clear();
    pendingSecondaryNotificationsRef.current.clear();
    deliveredAggregationsRef.current.clear();
    reservedAuthoritativeAggregationsRef.current.clear();
    reservedAuthoritativeOrderIdsRef.current.clear();
  }, []);

  const dismissNotification = useCallback((notificationId?: string) => {
    if (queueRef.current.dismiss(notificationId)) {
      setActiveNotification(queueRef.current.getActive());
    }
  }, []);

  const value = useMemo(
    () => ({
      activeNotification,
      consumeNotification,
      presentationLifecycle,
      dismissNotification,
      publishNotification,
      reserveAuthoritativeAggregation,
    }),
    [activeNotification, consumeNotification, dismissNotification, presentationLifecycle, publishNotification, reserveAuthoritativeAggregation],
  );

  return (
    <InAppNotificationsContext.Provider value={value}>
      <InAppNotificationSound notificationId={activeNotification?.id ?? null} />
      {children}
    </InAppNotificationsContext.Provider>
  );
}

export function useInAppNotifications() {
  const value = useContext(InAppNotificationsContext);
  if (!value) {
    throw new Error(
      'useInAppNotifications must be used inside InAppNotificationsProvider.',
    );
  }
  return value;
}
