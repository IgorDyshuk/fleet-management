import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useAuth } from './AuthProvider';
import { InAppNotificationSound } from './InAppNotificationSound';
import {
  InAppNotificationQueue,
  type InAppNotification,
} from './inAppNotificationQueue';

interface InAppNotificationsContextValue {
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
  notification: InAppNotification;
  timer: ReturnType<typeof setTimeout>;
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
      key={currentUser?.id ?? 'signed-out'}
    >
      {children}
    </InAppNotificationsSession>
  );
}

function InAppNotificationsSession({ children }: { children: ReactNode }) {
  const queueRef = useRef(new InAppNotificationQueue());
  const pendingAggregationsRef = useRef(new Map<string, PendingAggregatedNotification>());
  const pendingSecondaryNotificationsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const deliveredAggregationsRef = useRef(new Map<string, number>());
  const reservedAuthoritativeAggregationsRef = useRef(new Map<string, number>());
  const reservedAuthoritativeOrderIdsRef = useRef(new Map<string, number>());
  const [activeNotification, setActiveNotification] =
    useState<InAppNotification | null>(null);

  const publishImmediately = useCallback((notification: InAppNotification) => {
    const wasPublished = queueRef.current.publish(notification);
    if (wasPublished) {
      setActiveNotification(queueRef.current.getActive());
    }
    return wasPublished;
  }, []);

  const flushAggregatedNotification = useCallback((key: string) => {
    const pending = pendingAggregationsRef.current.get(key);
    if (!pending) return false;
    clearTimeout(pending.timer);
    pendingAggregationsRef.current.delete(key);
    deliveredAggregationsRef.current.set(key, Date.now());
    return publishImmediately(pending.notification);
  }, [publishImmediately]);

  const reserveAuthoritativeAggregation = useCallback((notification: InAppNotification) => {
    const aggregation = notification.aggregation;
    if (!aggregation?.authoritative) return;

    const reservedAt = Date.now();
    reservedAuthoritativeAggregationsRef.current.set(aggregation.key, reservedAt);
    for (const orderId of aggregation.affectedOrderIds ?? []) {
      reservedAuthoritativeOrderIdsRef.current.set(orderId, reservedAt);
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
      if (now - reservedAt < DELIVERED_INCIDENT_SUPPRESSION_MS) return true;
      reservedAuthoritativeAggregationsRef.current.delete(aggregation.key);
    }
    return (aggregation.affectedOrderIds ?? []).some((orderId) => {
      const orderReservedAt = reservedAuthoritativeOrderIdsRef.current.get(orderId);
      if (orderReservedAt === undefined) return false;
      if (now - orderReservedAt < DELIVERED_INCIDENT_SUPPRESSION_MS) return true;
      reservedAuthoritativeOrderIdsRef.current.delete(orderId);
      return false;
    });
  }, []);

  const publishNotification = useCallback((notification: InAppNotification) => {
    if (notification.presentationPriority === 'secondary') {
      if (pendingSecondaryNotificationsRef.current.has(notification.id)) return false;
      const timer = setTimeout(() => {
        pendingSecondaryNotificationsRef.current.delete(notification.id);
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
      && Date.now() - deliveredAt < DELIVERED_INCIDENT_SUPPRESSION_MS
    ) {
      return false;
    }
    if (deliveredAt !== undefined) {
      deliveredAggregationsRef.current.delete(aggregation.key);
    }

    const pending = pendingAggregationsRef.current.get(aggregation.key);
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
      notification: selected,
      timer,
    });

    // The backend aggregate already contains the final order set. It can be
    // delivered immediately and suppresses later list/detail fallbacks.
    if (selected.aggregation?.authoritative) {
      return flushAggregatedNotification(aggregation.key);
    }
    return true;
  }, [flushAggregatedNotification, isReservedByAuthoritativeAggregation, publishImmediately]);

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
      dismissNotification,
      publishNotification,
      reserveAuthoritativeAggregation,
    }),
    [activeNotification, dismissNotification, publishNotification, reserveAuthoritativeAggregation],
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
