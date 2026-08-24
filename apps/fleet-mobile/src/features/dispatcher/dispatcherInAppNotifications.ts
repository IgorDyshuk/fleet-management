import type {
  OrderAttentionReason,
  OrderListItem,
} from '@/services/orders/ordersModel';
import type { InAppNotification } from '@/state/inAppNotificationQueue';

type OrdersProjection = Readonly<Record<string, OrderListItem>>;

const orderTarget = (notificationId: string, order: OrderListItem) => ({
  accessibilityLabel: `Відкрити замовлення ${order.orderNumber}`,
  href: `/(app)/dispatcher/orders/${order.id}?notificationId=${encodeURIComponent(notificationId)}`,
});

const activeReasons = (order: OrderListItem) =>
  (order.attentionReasons ?? []).filter((reason) => reason.resolvedAt === null);

const reasonIdentity = (reason: OrderAttentionReason) =>
  `${reason.code}:${reason.detectedAt}`;

const isNewActiveReason = (
  previous: OrderListItem,
  nextReason: OrderAttentionReason,
) => !(previous.attentionReasons ?? []).some(
  (previousReason) => previousReason.resolvedAt === null
    && reasonIdentity(previousReason) === reasonIdentity(nextReason),
);

const attentionNotification = (
  order: OrderListItem,
  reason: OrderAttentionReason,
): InAppNotification | null => {
  const id = `dispatcher:${reason.code}:${order.id}:${reason.detectedAt}`;
  const target = orderTarget(id, order);

  switch (reason.code) {
    case 'driver_rejected':
      return {
        id,
        message: `Водій відмовився від термінового рейсу ${order.orderNumber}. Замовлення знову потребує рішення.`,
        priority: 'critical',
        role: 'dispatcher',
        target,
        title: 'Водій відмовив',
      };
    case 'driver_confirmation_timeout':
      return {
        id,
        message: `Водій не відповів на терміновий рейс ${order.orderNumber}. Замовлення знову потребує рішення.`,
        priority: 'critical',
        role: 'dispatcher',
        target,
        title: 'Водій не відповів',
      };
    case 'resource_unavailable':
      return {
        id,
        message: `Борт для замовлення ${order.orderNumber} став недоступним. Замовлення потребує нового рішення.`,
        priority: 'critical',
        role: 'dispatcher',
        target,
        title: 'Борт недоступний',
      };
    case 'pickup_soon':
      return {
        id,
        message: `До подачі замовлення ${order.orderNumber} залишилося мало часу, але борт не призначено.`,
        priority: 'critical',
        role: 'dispatcher',
        target,
        title: 'Скоро подача без борта',
      };
    case 'pickup_overdue':
      return {
        id,
        message: `Час подачі замовлення ${order.orderNumber} настав, але борт не призначено.`,
        priority: 'critical',
        role: 'dispatcher',
        target,
        title: 'Подача без борта',
      };
    default:
      return null;
  }
};

/**
 * Turns externally observed dispatcher order updates into foreground banners.
 * The order projection remains the source of truth; this presentation layer
 * intentionally never announces a command made by the current dispatcher.
 */
export const getDispatcherInAppNotifications = (
  previousOrders: OrdersProjection,
  nextOrders: OrdersProjection,
): InAppNotification[] => {
  const notifications: InAppNotification[] = [];

  for (const order of Object.values(nextOrders)) {
    const previous = previousOrders[order.id];
    if (!previous) continue;

    if (
      previous.assignedVehicle?.id !== order.assignedVehicle?.id
      && order.assignedVehicle
      && order.status !== 'cancelled'
      && order.status !== 'completed'
    ) {
      const id = `dispatcher:vehicle-assigned:${order.id}:${order.assignment?.id ?? order.version ?? order.updatedAt ?? 'current'}`;
      notifications.push({
        id,
        message: `Логіст призначив борт ${order.assignedVehicle.boardNumber} на замовлення ${order.orderNumber}.`,
        priority: 'normal',
        role: 'dispatcher',
        target: orderTarget(id, order),
        title: 'Борт призначено',
      });
    }

    if (
      order.priority === 'urgent'
      && previous.assignment?.status === 'pending_driver'
      && order.assignment?.status === 'confirmed'
    ) {
      const id = `dispatcher:urgent-accepted:${order.id}:${order.assignment.id}`;
      notifications.push({
        id,
        message: `Водій прийняв терміновий рейс ${order.orderNumber}.`,
        priority: 'normal',
        role: 'dispatcher',
        target: orderTarget(id, order),
        title: 'Водій підтвердив рейс',
      });
    }

    for (const reason of activeReasons(order)) {
      if (!isNewActiveReason(previous, reason)) continue;
      const notification = attentionNotification(order, reason);
      if (notification) notifications.push(notification);
    }

    if (previous.status !== 'cancelled' && order.status === 'cancelled') {
      const id = `dispatcher:order-cancelled:${order.id}:${order.version ?? order.updatedAt ?? 'current'}`;
      notifications.push({
        id,
        message: `Замовлення ${order.orderNumber} скасовано.`,
        priority: 'high',
        role: 'dispatcher',
        target: orderTarget(id, order),
        title: 'Замовлення скасовано',
      });
    }

    if (previous.status !== 'completed' && order.status === 'completed') {
      const id = `dispatcher:trip-completed:${order.id}:${order.version ?? order.updatedAt ?? 'current'}`;
      notifications.push({
        id,
        message: `Рейс за замовленням ${order.orderNumber} завершено.`,
        priority: 'normal',
        role: 'dispatcher',
        target: orderTarget(id, order),
        title: 'Рейс завершено',
      });
    }
  }

  return notifications;
};
