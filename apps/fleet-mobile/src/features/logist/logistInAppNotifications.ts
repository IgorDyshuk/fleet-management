import type {
  OrderAttentionReason,
  OrderAttentionReasonCode,
  OrderListItem,
} from '@/services/orders/ordersModel';
import type { InAppNotification } from '@/state/inAppNotificationQueue';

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

const attentionNotifications: Partial<Record<
  OrderAttentionReasonCode,
  (order: OrderListItem, reason: OrderAttentionReason) => InAppNotification
>> = {
  assignment_conflict: (order, reason) => {
    const id = `logist:assignment-conflict:${order.id}:${reason.detectedAt}`;
    return {
      id,
      message: `Для замовлення ${order.orderNumber} виявлено конфлікт графіка. Перевірте призначення.`,
      priority: 'high',
      role: 'logist',
      target: orderTarget(id, order),
      title: 'Конфлікт графіка',
    };
  },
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
  const vehicleId = reason.details?.vehicleId;
  if (typeof vehicleId === 'string' && vehicleId) {
    return `${vehicleId}:${reason.detectedAt}`;
  }
  return `${order.assignedVehicle?.id ?? order.id}:${reason.detectedAt}`;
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

      const makeNotification = attentionNotifications[reason.code];
      if (makeNotification) {
        notifications.push(makeNotification(order, reason));
      }
    }

    if (isPickupSoon(order, now) && !isPickupSoon(previous, now)) {
      const id = `logist:pickup-soon:${order.id}:${order.scheduledAt}`;
      notifications.push({
        id,
        message: `До подачі замовлення ${order.orderNumber} залишилося менше двох годин, а борт не призначено.`,
        priority: 'critical',
        role: 'logist',
        target: orderTarget(id, order),
        title: 'Скоро подача без борта',
      });
    }
  }

  for (const { orders, reason } of resourceIncidents.values()) {
    const id = `logist:resource-unavailable:${resourceIncidentKey(orders[0], reason)}`;
    const count = orders.length;
    notifications.push({
      id,
      message: count === 1
        ? `Борт став недоступним: замовлення ${orders[0].orderNumber} потребує перепризначення.`
        : `Борт став недоступним: затронуто ${count} замовлень, потрібне перепризначення.`,
      priority: 'critical',
      role: 'logist',
      target: count === 1 ? orderTarget(id, orders[0]) : queueTarget(id),
      title: 'Борт недоступний',
    });
  }

  return notifications;
};
