import type { AdminRecentEvent } from '../../features/admin/adminOverviewModel.ts';

export type AdminRecentEventDraft = Pick<
  AdminRecentEvent,
  'accent' | 'description' | 'fallback' | 'icon' | 'title'
> & {
  occurredAt?: string;
};

export interface AdminRecentEventsJournal {
  getEvents(): AdminRecentEvent[];
  record(event: AdminRecentEventDraft): void;
  subscribe(listener: () => void): () => void;
}

const formatEventTime = (value: string) =>
  new Date(value).toLocaleString('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
  });

export class InMemoryAdminRecentEventsJournal
  implements AdminRecentEventsJournal
{
  private events: AdminRecentEvent[] = [];

  private sequence = 0;

  private readonly listeners = new Set<() => void>();

  getEvents(): AdminRecentEvent[] {
    return this.events.map((event) => ({ ...event }));
  }

  record(event: AdminRecentEventDraft): void {
    const occurredAt = event.occurredAt ?? new Date().toISOString();
    this.sequence += 1;
    this.events = [
      {
        ...event,
        id: `local-admin-event-${Date.now()}-${this.sequence}`,
        occurredAt,
        time: formatEventTime(occurredAt),
      },
      ...this.events,
    ].slice(0, 50);
    this.listeners.forEach((listener) => listener());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const userEventVisual = {
  accent: 'green',
  fallback: '👥',
  icon: { ios: 'person.2', android: 'group', web: 'group' },
} as const;

export const vehicleEventVisual = {
  accent: 'blue',
  fallback: '🚘',
  icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
} as const;
