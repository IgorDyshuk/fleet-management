import type {
  OrderAttentionReason,
  OrderAttentionReasonCode,
  OrderListItem,
} from '@/services/orders/ordersModel';
import type { InAppNotification } from '@/state/inAppNotificationQueue';
import { vehicleBreakdownAggregationKey } from '../fleet/vehicleBreakdownInAppNotifications.ts';
import { getBreakdownVehicleSnapshotLabel } from '../fleet/breakdownVehicleSnapshot.ts';

type OrdersProjection = Readonly<Record<string, OrderListItem>>;

export interface LogistInAppNotificationOptions {
  /** The urgent-waiting screen owns the response transition for this order. */
  suppressUrgentResponseForOrderId?: string | null;
}

const PICKUP_SOON_WINDOW_MS = 2 * 60 * 60 * 1_000;

const orderTarget = (notificationId: string, order: OrderListItem) => ({
  accessibilityLabel: `Відкрити замовлення ${order.orderNumber}`,
  href: `/(app)/logist/orders/${order.id}?notificationId=${encodeURIComponent(notificationId)}`,
});

const queueTarget = (notificationId: string) => ({
  accessibilityLabel: 'Відкрити чергу логіста',
  href: `/(app)/logist?tab=queue&notificationId=${encodeURIComponent(notificationId)}`,
});

const isWaitingForLogist = (order: OrderListItem) =>
  order.status === 'created' || order.status === 'waiting_logist';

const activeReasons = (order: OrderListItem) =>
  (order.attentionReasons ?? []).filter((reason) => reason.resolvedAt === null);

const reasonIdentity = (reason: OrderAttentionReason) =>
  `${reason.code}:${reason.detectedAt}`;

const isNewActiveReason = (
  previous: OrderListItem | undefined,
  nextReason: OrderAttentionReason,
) => !(previous?.attentionReasons ?? []).some(
  (previousReason) => previousReason.resolvedAt === null
    && reasonIdentity(previousReason) === reasonIdentity(nextReason),
);

const conflictPairKey = (order: OrderListItem, reason: OrderAttentionReason) => {
  const conflictingOrderId = reason.details?.conflictingOrderId;
  if (typeof conflictingOrderId !== 'string' || !conflictingOrderId) return null;
  return [order.id, conflictingOrderId].sort().join(':');
};

const conflictingOrderNumber = (reason: OrderAttentionReason) => {
  const number = reason.details?.conflictingOrderNumber;
  return typeof number === 'string' && number ? number : 'іншим замовленням';
};

const isPickupSoon = (order: OrderListItem, now: Date) => {
  if (!isWaitingForLogist(order)) return false;
  const scheduledAt = Date.parse(order.scheduledAt);
  if (!Number.isFinite(scheduledAt)) return false;
  const untilPickup = scheduledAt - now.getTime();
  return untilPickup > 0 && untilPickup <= PICKUP_SOON_WINDOW_MS;
};

const priorityForNewOrder = (order: OrderListItem): InAppNotification['priority'] =>
  order.priority === 'urgent' ? 'critical' : 'normal';

const newOrderNotification = (order: OrderListItem): InAppNotification => {
  const id = `logist:new-order:${order.id}:${order.version ?? order.createdAt}`;
  const urgent = order.priority === 'urgent';
  return {
    id,
    message: urgent
      ? `Нове термінове замовлення ${order.orderNumber} очікує призначення борта.`
      : `Нове планове замовлення ${order.orderNumber} очікує призначення борта.`,
    priority: priorityForNewOrder(order),
    role: 'logist',
    target: orderTarget(id, order),
    title: urgent ? 'Нове термінове замовлення' : 'Нове планове замовлення',
  };
};

/**
 * `pickup_soon` is time-derived on the client as a safety net, while the
 * backend can also materialize it as an attention reason. Keep one stable
 * notification id for both delivery paths so a list update and the clock
 * crossing the two-hour boundary never create duplicate banners.
 */
export const getLogistPickupSoonNotification = (
  order: OrderListItem,
  now = new Date(),
): InAppNotification | null => {
  if (!isPickupSoon(order, now)) return null;

  const id = `logist:pickup-soon:${order.id}:${order.scheduledAt}`;
  return {
    id,
    message: `До подачі замовлення ${order.orderNumber} залишилося менше двох годин, а борт не призначено.`,
    priority: 'critical',
    presentationPriority: 'secondary',
    role: 'logist',
    target: orderTarget(id, order),
    title: 'Скоро подача без борта',
  };
};

const attentionNotifications: Partial<Record<
  OrderAttentionReasonCode,
  (order: OrderListItem, reason: OrderAttentionReason) => InAppNotification
>> = {
  driver_confirmation_timeout: (order, reason) => {
    const id = `logist:driver-timeout:${order.id}:${reason.detectedAt}`;
    return {
      id,
      message: `Водій не відповів на термінове замовлення ${order.orderNumber}. Потрібне перепризначення.`,
      priority: 'critical',
      role: 'logist',
      target: orderTarget(id, order),
      title: 'Водій не відповів',
    };
  },
  driver_rejected: (order, reason) => {
    const id = `logist:driver-rejected:${order.id}:${reason.detectedAt}`;
    return {
      id,
      message: `Водій відмовився від термінового замовлення ${order.orderNumber}. Потрібне перепризначення.`,
      priority: 'critical',
      role: 'logist',
      target: orderTarget(id, order),
      title: 'Водій відмовив',
    };
  },
  order_changed: (order, reason) => {
    const id = `logist:order-changed:${order.id}:${reason.detectedAt}`;
    return {
      id,
      message: `Диспетчер змінив критичні умови замовлення ${order.orderNumber}. Перевірте призначений борт.`,
      priority: 'high',
      role: 'logist',
      target: orderTarget(id, order),
      title: 'Змінено умови замовлення',
    };
  },
};

const resourceIncidentKey = (order: OrderListItem, reason: OrderAttentionReason) => {
  const incidentId = reason.details?.incidentId;
  if (typeof incidentId === 'string' && incidentId) return `incident:${incidentId}`;
  const vehicleId = reason.details?.vehicleId;
  if (typeof vehicleId === 'string' && vehicleId) return `vehicle:${vehicleId}`;
  return `order:${order.assignedVehicle?.id ?? order.id}`;
};

const resourceIncidentDetectedAt = (
  orders: readonly OrderListItem[],
  reason: OrderAttentionReason,
) => orders.reduce((earliest, order) => {
  const detectedAt = activeReasons(order).find(
    (candidate) => candidate.code === 'resource_unavailable'
      && resourceIncidentKey(order, candidate) === resourceIncidentKey(orders[0], reason),
  )?.detectedAt;
  return detectedAt && detectedAt < earliest ? detectedAt : earliest;
}, reason.detectedAt);

const resourceIncidentAggregationKey = (
  order: OrderListItem,
  reason: OrderAttentionReason,
) => {
  const vehicleId = reason.details?.vehicleId;
  if (typeof vehicleId === 'string' && vehicleId) {
    return vehicleBreakdownAggregationKey(vehicleId);
  }
  return `resource-unavailable:${resourceIncidentKey(order, reason)}`;
};

/**
 * Converts externally observed order changes into foreground notices for the
 * logist. Order attention remains the source of truth; this only surfaces a
 * newly actionable change without creating another order state.
 */
export const getLogistInAppNotifications = (
  previousOrders: OrdersProjection,
  nextOrders: OrdersProjection,
  now = new Date(),
  options: LogistInAppNotificationOptions = {},
): InAppNotification[] => {
  const notifications: InAppNotification[] = [];
  const resourceIncidents = new Map<string, { orders: OrderListItem[]; reason: OrderAttentionReason }>();
  const combinedReasonKeys = new Set<string>();
  const combinedConflictPairs = new Set<string>();

  // A dispatcher reschedule can create `order_changed` on the edited order and
  // reciprocal `assignment_conflict` reasons on both orders. Present that one
  // business result once, with the affected pair, rather than three banners.
  for (const order of Object.values(nextOrders)) {
    const previous = previousOrders[order.id];
    if (!previous) continue;
    const changedReason = activeReasons(order).find((reason) =>
      reason.code === 'order_changed' && isNewActiveReason(previous, reason));
    const conflictReason = activeReasons(order).find((reason) =>
      reason.code === 'assignment_conflict' && isNewActiveReason(previous, reason));
    if (!changedReason || !conflictReason) continue;

    const pairKey = conflictPairKey(order, conflictReason);
    if (!pairKey || combinedConflictPairs.has(pairKey)) continue;
    combinedConflictPairs.add(pairKey);

    const id = `logist:dispatcher-change-conflict:${pairKey}:${changedReason.detectedAt}`;
    notifications.push({
      id,
      message: `Диспетчер змінив умови замовлення ${order.orderNumber}. Тепер воно конфліктує із замовленням ${conflictingOrderNumber(conflictReason)}.`,
      priority: 'high',
      role: 'logist',
      target: orderTarget(id, order),
      title: 'Зміни створили конфлікт графіка',
    });
    combinedReasonKeys.add(`${order.id}:${reasonIdentity(changedReason)}`);
    combinedReasonKeys.add(`${order.id}:${reasonIdentity(conflictReason)}`);

    const conflictingOrderId = conflictReason.details?.conflictingOrderId;
    if (typeof conflictingOrderId !== 'string') continue;
    const conflictingOrder = nextOrders[conflictingOrderId];
    const conflictingPrevious = previousOrders[conflictingOrderId];
    if (!conflictingOrder || !conflictingPrevious) continue;
    for (const reason of activeReasons(conflictingOrder)) {
      if (
        reason.code === 'assignment_conflict'
        && conflictPairKey(conflictingOrder, reason) === pairKey
        && isNewActiveReason(conflictingPrevious, reason)
      ) {
        combinedReasonKeys.add(`${conflictingOrder.id}:${reasonIdentity(reason)}`);
      }
    }
  }

  for (const order of Object.values(nextOrders)) {
    const previous = previousOrders[order.id];

    if (!previous) {
      if (isWaitingForLogist(order)) {
        notifications.push(newOrderNotification(order));
      }
      continue;
    }

    if (
      order.priority === 'urgent'
      && previous.assignment?.status === 'pending_driver'
      && order.assignment?.status === 'confirmed'
      && options.suppressUrgentResponseForOrderId !== order.id
    ) {
      const id = `logist:urgent-accepted:${order.id}:${order.version ?? order.assignment.id}`;
      notifications.push({
        id,
      message: `Водій прийняв термінове замовлення ${order.orderNumber}.`,
        priority: 'normal',
        role: 'logist',
        target: orderTarget(id, order),
        title: 'Водій підтвердив рейс',
      });
    }

    for (const reason of activeReasons(order)) {
      if (!isNewActiveReason(previous, reason)) continue;
      if (combinedReasonKeys.has(`${order.id}:${reasonIdentity(reason)}`)) continue;

      // HTTP can deliver the materialized server reason before the periodic
      // clock observer sees the two-hour boundary. Surface it immediately;
      // getLogistPickupSoonNotification uses the same id as the observer.
      if (reason.code === 'pickup_soon') {
        const notification = getLogistPickupSoonNotification(order, now);
        if (notification) notifications.push(notification);
        continue;
      }

      if (
        options.suppressUrgentResponseForOrderId === order.id
        && (reason.code === 'driver_rejected' || reason.code === 'driver_confirmation_timeout')
      ) {
        continue;
      }

      if (reason.code === 'resource_unavailable') {
        const key = resourceIncidentKey(order, reason);
        const incident = resourceIncidents.get(key);
        if (incident) {
          incident.orders.push(order);
        } else {
          resourceIncidents.set(key, { orders: [order], reason });
        }
        continue;
      }

      // A schedule conflict remains visible in `Потребує уваги`, but it is
      // never a standalone banner. Dispatcher edits that create a conflict
      // are presented by the combined notification assembled above.
      if (reason.code === 'assignment_conflict') continue;

      const makeNotification = attentionNotifications[reason.code];
      if (makeNotification) {
        notifications.push(makeNotification(order, reason));
      }
    }

    if (isPickupSoon(order, now) && !isPickupSoon(previous, now)) {
      const notification = getLogistPickupSoonNotification(order, now);
      if (notification) notifications.push(notification);
    }
  }

  for (const { orders, reason } of resourceIncidents.values()) {
    const id = `logist:resource-unavailable:${resourceIncidentKey(orders[0], reason)}:${resourceIncidentDetectedAt(orders, reason)}`;
    const count = orders.length;
    const vehicleLabel = orders.flatMap((order) => activeReasons(order)
      .filter((candidate) => candidate.code === 'resource_unavailable'
        && resourceIncidentKey(order, candidate) === resourceIncidentKey(orders[0], reason))
      .map(getBreakdownVehicleSnapshotLabel))
      .find(Boolean) ?? getBreakdownVehicleSnapshotLabel(reason);
    const vehiclePrefix = vehicleLabel ? `Борт ${vehicleLabel}` : 'Борт';
    notifications.push({
      aggregation: {
        affectedOrderCount: count,
        affectedOrderIds: orders.map((order) => order.id),
        incidentId: typeof reason.details?.incidentId === 'string' ? reason.details.incidentId : undefined,
        key: resourceIncidentAggregationKey(orders[0], reason),
      },
      id,
      message: count === 1
        ? `${vehiclePrefix} став недоступним: замовлення ${orders[0].orderNumber} потребує перепризначення.`
        : `${vehiclePrefix} став недоступним: затронуто ${count} замовлень, потрібне перепризначення.`,
      priority: 'critical',
      presentationPriority: 'primary',
      role: 'logist',
      target: count === 1 ? orderTarget(id, orders[0]) : queueTarget(id),
      title: 'Борт недоступний',
    });
  }

  return notifications;
};
