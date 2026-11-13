export const pushNotificationKinds = [
  'urgent_order_created',
  'planned_order_created',
  'urgent_assignment_offered',
  'planned_assignment_created',
  'order_conditions_changed',
  'order_cancelled',
  'urgent_assignment_accepted',
  'driver_rejected',
  'driver_confirmation_timeout',
  'resource_unavailable',
  'vehicle_breakdown_affected_orders',
  'assignment_conflict',
  'pickup_soon',
  'pickup_overdue',
  'planned_trip_reminder',
  'vehicle_or_shift_unavailable',
  'trip_completed',
] as const;

export type PushNotificationKind = (typeof pushNotificationKinds)[number];

export interface PushEventResource {
  id: string;
  type: 'order' | 'vehicle' | 'shift' | 'driver_trip';
  version: number;
}

export interface PushEventNotification {
  groupKey: string | null;
  kind: PushNotificationKind;
  priority: 'critical' | 'normal';
}

/** Role-safe data delivered by the backend through Expo Push. */
export interface PushEventData {
  eventId: string;
  notification: PushEventNotification | null;
  occurredAt: string;
  resources: readonly PushEventResource[];
  schemaVersion: 1;
  type: string;
}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNotificationKind = (value: unknown): value is PushNotificationKind =>
  typeof value === 'string'
  && (pushNotificationKinds as readonly string[]).includes(value);

const readResource = (value: unknown): PushEventResource | null => {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== 'string'
    || !['order', 'vehicle', 'shift', 'driver_trip'].includes(String(value.type))
    || typeof value.version !== 'number'
    || !Number.isInteger(value.version)
    || value.version < 1
  ) {
    return null;
  }
  return {
    id: value.id,
    type: value.type as PushEventResource['type'],
    version: value.version,
  };
};

const readNotification = (value: unknown): PushEventNotification | null | undefined => {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return undefined;
  if (
    !isNotificationKind(value.kind)
    || (value.priority !== 'normal' && value.priority !== 'critical')
    || (value.groupKey !== null && typeof value.groupKey !== 'string')
  ) {
    return undefined;
  }
  return {
    groupKey: value.groupKey,
    kind: value.kind,
    priority: value.priority,
  };
};

/**
 * Reject unknown payloads rather than treating arbitrary provider data as a
 * Project Fleet event. Notification text is never parsed or used as state.
 */
export const readPushEventData = (value: unknown): PushEventData | null => {
  if (!isRecord(value)) return null;
  if (
    typeof value.eventId !== 'string'
    || typeof value.type !== 'string'
    || typeof value.occurredAt !== 'string'
    || value.schemaVersion !== 1
    || !Array.isArray(value.resources)
  ) {
    return null;
  }

  const resources = value.resources.map(readResource);
  if (resources.some((resource) => resource === null)) return null;

  const notification = readNotification(value.notification);
  if (notification === undefined) return null;

  return {
    eventId: value.eventId,
    notification,
    occurredAt: value.occurredAt,
    resources: resources as PushEventResource[],
    schemaVersion: 1,
    type: value.type,
  };
};

export const PENDING_PUSH_EVENT_MAX_AGE_MS = 30 * 60 * 1_000;

/** Validates a technical pending navigation intent, never a notification body. */
export const readPendingPushEvent = (
  value: unknown,
  userId: string,
  now = Date.now(),
): PushEventData | null => {
  if (!isRecord(value)
    || typeof value.savedAt !== 'number'
    || !Number.isFinite(value.savedAt)
    || value.savedAt > now
    || now - value.savedAt > PENDING_PUSH_EVENT_MAX_AGE_MS
    || (value.ownerUserId !== null && value.ownerUserId !== userId)) return null;
  return readPushEventData(value.event);
};
