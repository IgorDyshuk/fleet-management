import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useAuth } from './AuthProvider';
import {
  InAppNotificationQueue,
  type InAppNotification,
} from './inAppNotificationQueue';

interface InAppNotificationsContextValue {
  activeNotification: InAppNotification | null;
  dismissNotification(notificationId?: string): void;
  publishNotification(notification: InAppNotification): boolean;
}

const InAppNotificationsContext =
  createContext<InAppNotificationsContextValue | null>(null);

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
  const [activeNotification, setActiveNotification] =
    useState<InAppNotification | null>(null);

  const publishNotification = useCallback((notification: InAppNotification) => {
    const wasPublished = queueRef.current.publish(notification);
    if (wasPublished) {
      setActiveNotification(queueRef.current.getActive());
    }
    return wasPublished;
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
    }),
    [activeNotification, dismissNotification, publishNotification],
  );

  return (
    <InAppNotificationsContext.Provider value={value}>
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
