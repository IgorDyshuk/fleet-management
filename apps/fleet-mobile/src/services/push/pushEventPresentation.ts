import type { FleetUser } from '@project-fleet/shared';

import {
  vehicleBreakdownAggregationKey,
  vehicleBreakdownNotificationId,
} from '../../features/fleet/vehicleBreakdownInAppNotifications.ts';
import type { InAppNotification } from '@/state/inAppNotificationQueue';
import type { PushEventData } from './pushEvent';

const firstResourceId = (
  event: PushEventData,
  type: 'order' | 'vehicle' | 'shift' | 'driver_trip',
) =>
  event.resources.find((resource) => resource.type === type)?.id ?? null;

const targetFor = (
  role: FleetUser['role'],
  event: PushEventData,
  notificationId: string,
): InAppNotification['target'] => {
  const orderId = firstResourceId(event, 'order');
  const affectedOrderIds = event.resources
    .filter((resource) => resource.type === 'order')
    .map((resource) => resource.id);
  const orderCount = affectedOrderIds.length;
  const vehicleId = firstResourceId(event, 'vehicle');
  const isAggregateBreakdown = event.notification?.kind === 'vehicle_breakdown_affected_orders';
  const query = `notificationId=${encodeURIComponent(notificationId)}`;

  if (role === 'driver') {
    const isOrderCancellation = event.notification?.kind === 'order_cancelled';
    const driverTripId = isOrderCancellation
      ? null
      : firstResourceId(event, 'driver_trip');
    const opensShift = event.notification?.kind === 'vehicle_or_shift_unavailable'
      || (!driverTripId && firstResourceId(event, 'shift') !== null);
    const tripQuery = driverTripId
      ? `&tripId=${encodeURIComponent(driverTripId)}`
      : '';
    return {
      accessibilityLabel: isOrderCancellation
        ? 'Відкрити робоче місце водія'
        : opensShift
        ? 'Відкрити зміну водія'
        : 'Відкрити рейс водія',
      inPlaceDriverUrgentTripId: event.notification?.kind === 'urgent_assignment_offered'
        ? driverTripId ?? 'pending' : undefined,
      href: `/(app)/driver?tab=${opensShift ? 'shift' : 'trips'}&${query}${tripQuery}`,
    };
  }
  if (role === 'logist') {
    if (isAggregateBreakdown && orderCount === 0 && vehicleId) {
      return {
        accessibilityLabel: 'Відкрити борт у ресурсах логіста',
        href: `/(app)/logist/resources/${vehicleId}?${query}`,
      };
    }
    return orderId && (!isAggregateBreakdown || orderCount === 1)
      ? {
          accessibilityLabel: 'Відкрити замовлення логіста',
          href: `/(app)/logist/orders/${orderId}?${query}`,
        }
      : {
          accessibilityLabel: 'Відкрити чергу логіста',
          href: `/(app)/logist?tab=queue&${query}`,
        };
  }
  if (role === 'dispatcher') {
    return orderId && (!isAggregateBreakdown || orderCount === 1)
      ? {
          accessibilityLabel: 'Відкрити замовлення диспетчера',
          href: `/(app)/dispatcher/orders/${orderId}?${query}`,
        }
      : {
          accessibilityLabel: 'Відкрити робоче місце диспетчера',
          href: `/(app)/dispatcher?${query}`,
        };
  }
  return vehicleId
    ? {
        accessibilityLabel: 'Відкрити борт адміністратора',
        href: `/(app)/admin/vehicles/${vehicleId}?${query}`,
      }
    : orderId
      ? {
          accessibilityLabel: 'Відкрити замовлення адміністратора',
          href: `/(app)/admin/orders/${orderId}?${query}`,
        }
      : {
          accessibilityLabel: 'Відкрити робоче місце адміністратора',
          href: `/(app)/admin?${query}`,
        };
};

interface PushEventPresentationOptions {
  body?: string | null;
  orderNumbersById?: ReadonlyMap<string, string>;
  assignmentIdsByOrderId?: ReadonlyMap<string, string>;
  title?: string | null;
}

const fallbackCopy = (
  role: FleetUser['role'],
  event: PushEventData,
  orderNumbersById?: ReadonlyMap<string, string>,
) => {
  switch (event.notification?.kind) {
    case 'vehicle_breakdown_affected_orders': {
      const orderResources = event.resources.filter((resource) => resource.type === 'order');
      const affectedOrders = orderResources.length;
      const singleOrderNumber = affectedOrders === 1
        ? orderNumbersById?.get(orderResources[0].id) ?? null
        : null;
      return {
        title: role === 'admin' ? 'Поломка борта' : 'Борт недоступний',
        message: affectedOrders > 0
          ? role === 'admin'
            ? `Поломка борта вплинула на ${affectedOrders} ${affectedOrders === 1 ? 'замовлення' : 'замовлень'}.`
            : singleOrderNumber
              ? role === 'logist'
                ? `Борт став недоступним: замовлення ${singleOrderNumber} потребує перепризначення.`
                : `Борт для замовлення ${singleOrderNumber} став недоступним. Замовлення потребує нового рішення.`
            : role === 'logist'
              ? `Борт став недоступним: затронуто ${affectedOrders} ${affectedOrders === 1 ? 'замовлення' : 'замовлень'}, потрібне перепризначення.`
              : `Борт став недоступним: затронуто ${affectedOrders} ${affectedOrders === 1 ? 'замовлення' : 'замовлень'}, потрібне нове рішення.`
          : 'Борт передано в ремонт. Активних замовлень не було.',
      };
    }
    case 'driver_confirmation_timeout':
      return { title: 'Водій не відповів', message: 'Термін підтвердження термінового рейсу минув.' };
    case 'driver_rejected':
      return { title: 'Водій відмовив', message: 'Терміновий рейс потребує нового рішення.' };
    case 'order_conditions_changed':
      return { title: 'Змінено умови замовлення', message: 'Перевірте актуальні умови рейсу.' };
    case 'order_cancelled': {
      const orderId = firstResourceId(event, 'order');
      const orderNumber = orderId ? orderNumbersById?.get(orderId) ?? null : null;
      return {
        title: 'Замовлення скасовано',
        message: orderNumber
          ? `Замовлення ${orderNumber} скасовано логістом.`
          : 'Призначене замовлення скасовано логістом.',
      };
    }
    case 'urgent_assignment_offered':
      return { title: 'Новий терміновий рейс', message: 'Потрібна ваша відповідь на пропозицію рейсу.' };
    case 'urgent_order_created':
      return { title: 'Нове термінове замовлення', message: 'Замовлення очікує призначення борта.' };
    default:
      return { title: 'Оновлено робочі дані', message: 'Відкрийте робоче місце, щоб побачити актуальний стан.' };
  }
};

/**
 * Uses alert copy supplied by the server only for presentation. State and
 * navigation targets are based on the role-safe event payload and REST resync.
 */
export const presentPushEvent = (
  role: FleetUser['role'],
  event: PushEventData,
  options: PushEventPresentationOptions = {},
): InAppNotification | null => {
  if (!event.notification) return null;
  // The approved admin matrix has exactly one alert. Do not accidentally
  // surface a future or misrouted operational event to administrators.
  if (
    role === 'admin'
    && event.notification.kind !== 'vehicle_breakdown_affected_orders'
  ) {
    return null;
  }
  const affectedOrderCount = event.resources.filter((resource) => resource.type === 'order').length;
  const affectedOrderIds = event.resources
    .filter((resource) => resource.type === 'order')
    .map((resource) => resource.id);
  if (
    role === 'dispatcher'
    && event.notification.kind === 'vehicle_breakdown_affected_orders'
    && affectedOrderCount === 0
  ) {
    return null;
  }
  const fallback = fallbackCopy(role, event, options.orderNumbersById);
  const vehicle = event.resources.find((resource) => resource.type === 'vehicle');
  const isAggregateBreakdown = event.notification.kind === 'vehicle_breakdown_affected_orders';
  const cancelledDriverOrderId = role === 'driver' && event.notification.kind === 'order_cancelled'
    ? firstResourceId(event, 'order')
    : null;
  const cancelledAssignmentId = cancelledDriverOrderId
    ? options.assignmentIdsByOrderId?.get(cancelledDriverOrderId) : undefined;
  const cancellationId = `driver:trip-cancelled:${cancelledDriverOrderId}`;
  const id = isAggregateBreakdown && vehicle
    ? vehicleBreakdownNotificationId(vehicle)
    : cancelledDriverOrderId
      ? cancelledAssignmentId ? `${cancellationId}:${cancelledAssignmentId}` : cancellationId
    : event.eventId;
  return {
    aggregation: isAggregateBreakdown
      ? {
          affectedOrderCount,
          affectedOrderIds,
          authoritative: true,
          incidentId: event.notification.groupKey?.startsWith('breakdown:')
            ? event.notification.groupKey.slice('breakdown:'.length) : undefined,
          vehicleVersion: vehicle?.version,
          key: vehicle
            ? vehicleBreakdownAggregationKey(vehicle.id)
            : event.notification.groupKey ?? `vehicle-breakdown:${event.eventId}`,
        }
      : undefined,
    id,
    deduplicationAliases: cancelledDriverOrderId ? [cancellationId] : undefined,
    // The backend now renders the complete role-safe breakdown text, including
    // the board label and the affected-order count. Keep it intact: the OS
    // uses the same text in background, and replacing it after REST resync
    // would make the foreground banner less informative than the system push.
    message: options.body?.trim() || fallback.message,
    priority: event.notification.priority === 'critical' ? 'critical' : 'normal',
    presentationPriority: isAggregateBreakdown ? 'primary' : undefined,
    role,
    target: targetFor(role, event, id),
    title: options.title?.trim() || fallback.title,
  };
};
