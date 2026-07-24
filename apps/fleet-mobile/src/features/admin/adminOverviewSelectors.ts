import type { AdminRecentEvent } from './adminOverviewModel';

export const ADMIN_OVERVIEW_RECENT_EVENTS_LIMIT = 5;

const getEventTime = (event: AdminRecentEvent) => {
  const timestamp = Date.parse(event.occurredAt);
  return Number.isNaN(timestamp) ? 0 : timestamp;
};

export const getSortedRecentEvents = (
  events: readonly AdminRecentEvent[],
): AdminRecentEvent[] =>
  events
    .map((event, index) => ({ event, index }))
    .sort((left, right) => {
      const timeDiff = getEventTime(right.event) - getEventTime(left.event);
      return timeDiff === 0 ? left.index - right.index : timeDiff;
    })
    .map(({ event }) => event);

export const getOverviewRecentEvents = (
  events: readonly AdminRecentEvent[],
): AdminRecentEvent[] =>
  getSortedRecentEvents(events).slice(0, ADMIN_OVERVIEW_RECENT_EVENTS_LIMIT);
