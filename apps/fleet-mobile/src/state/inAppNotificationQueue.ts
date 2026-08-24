import type { FleetUser } from '@project-fleet/shared';

export type InAppNotificationPriority = 'critical' | 'high' | 'normal';

export interface InAppNotificationTarget {
  accessibilityLabel: string;
  href: string;
}

export interface InAppNotification {
  id: string;
  message: string;
  priority: InAppNotificationPriority;
  role: FleetUser['role'];
  target: InAppNotificationTarget | null;
  title: string;
}

/**
 * Keeps foreground operational notices ordered and prevents the same domain
 * event from being presented twice when a service retries or replays it.
 */
export class InAppNotificationQueue {
  private active: InAppNotification | null = null;

  private readonly deliveredIds = new Set<string>();

  private readonly pending: InAppNotification[] = [];

  getActive() {
    return this.active;
  }

  publish(notification: InAppNotification) {
    if (this.deliveredIds.has(notification.id)) {
      return false;
    }

    this.deliveredIds.add(notification.id);
    if (this.active) {
      this.pending.push(notification);
    } else {
      this.active = notification;
    }
    return true;
  }

  dismiss(notificationId?: string) {
    if (!this.active || (notificationId && this.active.id !== notificationId)) {
      return false;
    }

    this.active = this.pending.shift() ?? null;
    return true;
  }

  reset() {
    this.active = null;
    this.pending.length = 0;
    this.deliveredIds.clear();
  }
}
