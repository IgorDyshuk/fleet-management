import type { FleetUser } from '@project-fleet/shared';

export type InAppNotificationPriority = 'critical' | 'high' | 'normal';

export interface InAppNotificationTarget {
  accessibilityLabel: string;
  href: string;
  /** Opens a newly assigned planned driver trip without re-entering its route. */
  inPlaceDriverPlannedTripId?: string;
  inPlaceDriverUrgentTripId?: string;
}

export interface InAppNotification {
  /**
   * Several REST projections can describe one vehicle incident at different
   * completeness levels (0, 1, then N affected orders). The presentation
   * provider briefly collapses candidates with the same key and keeps the
   * most complete one before it reaches this queue.
   */
  aggregation?: {
    affectedOrderCount: number;
    /**
     * Lets an authoritative aggregate event suppress a later order-level
     * projection even when an older backend response omitted the vehicle id.
     */
    affectedOrderIds?: readonly string[];
    authoritative?: boolean;
    incidentId?: string;
    vehicleVersion?: number;
    key: string;
  };
  /** Legacy transport identities suppressed after this notice is delivered. */
  deduplicationAliases?: readonly string[];
  id: string;
  message: string;
  priority: InAppNotificationPriority;
  /**
   * A board breakdown is the root incident for any secondary effects such as
   * pickup-soon. It must be visible before those follow-up alerts, even when
   * both are technically critical.
   */
  presentationPriority?: 'primary' | 'secondary';
  role: FleetUser['role'];
  target: InAppNotificationTarget | null;
  title: string;
}

/** Missing metadata keeps legacy collapse; explicit newer incidents must win. */
export const isSameNotificationIncident = (
  left: NonNullable<InAppNotification['aggregation']>,
  right: NonNullable<InAppNotification['aggregation']>,
) => {
  if (left.incidentId && right.incidentId) return left.incidentId === right.incidentId;
  if (left.vehicleVersion !== undefined && right.vehicleVersion !== undefined) {
    return left.vehicleVersion === right.vehicleVersion;
  }
  return true;
};

/**
 * Keeps foreground operational notices ordered and prevents the same domain
 * event from being presented twice when a service retries or replays it.
 */
export class InAppNotificationQueue {
  private active: InAppNotification | null = null;

  private readonly deliveredIds = new Set<string>();

  private readonly pending: InAppNotification[] = [];

  private enqueue(notification: InAppNotification) {
    if (notification.presentationPriority !== 'primary') {
      this.pending.push(notification);
      return;
    }
    const firstSecondaryIndex = this.pending.findIndex(
      (item) => item.presentationPriority !== 'primary',
    );
    if (firstSecondaryIndex === -1) {
      this.pending.push(notification);
    } else {
      this.pending.splice(firstSecondaryIndex, 0, notification);
    }
  }

  getActive() {
    return this.active;
  }

  remember(notificationId: string) {
    this.deliveredIds.add(notificationId);
  }

  publish(notification: InAppNotification) {
    if (this.deliveredIds.has(notification.id)) {
      return false;
    }

    this.deliveredIds.add(notification.id);
    for (const alias of notification.deduplicationAliases ?? []) this.deliveredIds.add(alias);
    if (notification.presentationPriority === 'primary') {
      if (this.active && this.active.presentationPriority !== 'primary') {
        const interrupted = this.active;
        this.active = notification;
        this.enqueue(interrupted);
      } else if (this.active) {
        this.enqueue(notification);
      } else {
        this.active = notification;
      }
    } else if (this.active) {
      this.enqueue(notification);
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

  /** Drop visible/queued banners on background, retaining session deduplication. */
  clearPresentation() {
    this.active = null;
    this.pending.length = 0;
  }

  reset() {
    this.active = null;
    this.pending.length = 0;
    this.deliveredIds.clear();
  }
}
