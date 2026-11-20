import { getDispatcherInAppNotifications } from '../../../../fleet-mobile/src/features/dispatcher/dispatcherInAppNotifications.ts';
import type { InAppNotification } from '../../../../fleet-mobile/src/state/inAppNotificationQueue.ts';
import type { OrderListItem } from './domain';
export { InAppNotificationQueue, isSameNotificationIncident } from '../../../../fleet-mobile/src/state/inAppNotificationQueue.ts';
export type { InAppNotification };

/** Shared mobile rules, with web navigation adapted only at presentation time. */
export class DispatcherNotificationObserver {
  private previous: Record<string, OrderListItem> | null = null;
  knownOrders() { return Object.values(this.previous ?? {}); }
  acknowledge(order: OrderListItem) {
    if (this.previous) this.previous[order.id] = order;
  }
  observe(orders: readonly OrderListItem[]) {
    const next = Object.fromEntries(orders.map((order) => [order.id, order]));
    // A response started before a local write must not roll the baseline back.
    for (const previous of this.knownOrders()) {
      if (next[previous.id] && (next[previous.id].version ?? 0) < (previous.version ?? 0)) next[previous.id] = previous;
    }
    const notifications = this.previous ? getDispatcherInAppNotifications(this.previous, next) : [];
    // During a breakdown, affected orders can arrive over consecutive polls.
    // Rebuild each new incident from the full current snapshot, including its
    // previously seen members, so the settling window can select 1 -> N.
    const complete = notifications.map((notification) => {
      if (!notification.aggregation) return notification;
      const baseline = Object.fromEntries(Object.entries(this.previous ?? {}).map(([id, order]) => [id, {
        ...order, attentionReasons: order.attentionReasons?.filter((reason) => reason.code !== 'resource_unavailable'),
      }]));
      return getDispatcherInAppNotifications(baseline, next).find((candidate) =>
        candidate.aggregation?.key === notification.aggregation!.key
        && candidate.aggregation?.incidentId === notification.aggregation!.incidentId) ?? notification;
    });
    this.previous = next;
    return complete;
  }
}

export function notificationOrderId(notification: InAppNotification): string | null {
  const path = notification.target?.href.split('?')[0] ?? '';
  return path.startsWith('/(app)/dispatcher/orders/') ? path.slice('/(app)/dispatcher/orders/'.length) : null;
}
