import type { FleetUser } from '@project-fleet/shared';

import { vehicleBreakdownNotificationId } from '../../features/fleet/vehicleBreakdownInAppNotifications.ts';
import type { InAppNotification } from '@/state/inAppNotificationQueue';
import type { PushEventData } from './pushEvent';

const firstResourceId = (event: PushEventData, type: 'order' | 'vehicle') =>
  event.resources.find((resource) => resource.type === type)?.id ?? null;

const targetFor = (
  role: FleetUser['role'],
  event: PushEventData,
  notificationId: string,
): InAppNotification['target'] => {
  const orderId = firstResourceId(event, 'order');
  const vehicleId = firstResourceId(event, 'vehicle');
  const query = `notificationId=${encodeURIComponent(notificationId)}`;

  if (role === 'driver') {
    return {
      accessibilityLabel: 'Відкрити робоче місце водія',
      href: `/(app)/driver?tab=trips&${query}`,
    };
  }
  if (role === 'logist') {
    return orderId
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
    return orderId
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

const fallbackCopy = (event: PushEventData) => {
  switch (event.notification?.kind) {
    case 'vehicle_breakdown_affected_orders': {
      const affectedOrders = event.resources.filter((resource) => resource.type === 'order').length;
      return {
        title: 'Поломка борта',
        message: affectedOrders > 0
          ? `Поломка борта вплинула на ${affectedOrders} ${affectedOrders === 1 ? 'замовлення' : 'замовлень'}.`
          : 'Борт передано в ремонт. Активних замовлень не було.',
      };
    }
    case 'driver_confirmation_timeout':
      return { title: 'Водій не відповів', message: 'Термін підтвердження термінового рейсу минув.' };
    case 'driver_rejected':
      return { title: 'Водій відмовив', message: 'Терміновий рейс потребує нового рішення.' };
    case 'order_conditions_changed':
      return { title: 'Змінено умови замовлення', message: 'Перевірте актуальні умови рейсу.' };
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
  alert: { body?: string | null; title?: string | null } = {},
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
  const fallback = fallbackCopy(event);
  const vehicle = event.resources.find((resource) => resource.type === 'vehicle');
  const id = event.notification.kind === 'vehicle_breakdown_affected_orders' && vehicle
    ? vehicleBreakdownNotificationId(vehicle)
    : event.eventId;
  return {
    id,
    message: alert.body?.trim() || fallback.message,
    priority: event.notification.priority === 'critical' ? 'critical' : 'normal',
    role,
    target: targetFor(role, event, id),
    title: alert.title?.trim() || fallback.title,
  };
};
