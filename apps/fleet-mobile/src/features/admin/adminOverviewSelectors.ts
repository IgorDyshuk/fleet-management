import type {
  AdminAttentionEvent,
  AdminRecentEvent,
} from './adminOverviewModel';

export const ADMIN_OVERVIEW_ATTENTION_EVENTS_LIMIT = 3;
export const ADMIN_EVENTS_PAGE_SIZE = 20;
// Seven fixtures are intentionally shown while the order, user and vehicle
// event cards are being reviewed. Restore the product limit after approval.
export const ADMIN_OVERVIEW_RECENT_EVENTS_LIMIT = 7;

const getEventTime = (event: AdminAttentionEvent | AdminRecentEvent) => {
  const timestamp = Date.parse(event.occurredAt);
  return Number.isNaN(timestamp) ? 0 : timestamp;
};

const attentionSeverityPriority: Record<AdminAttentionEvent['severity'], number> = {
  danger: 0,
  warning: 1,
};

export const getSortedAttentionEvents = (
  events: readonly AdminAttentionEvent[],
): AdminAttentionEvent[] =>
  events
    .map((event, index) => ({ event, index }))
    .sort((left, right) => {
      const severityDiff =
        attentionSeverityPriority[left.event.severity] -
        attentionSeverityPriority[right.event.severity];
      if (severityDiff !== 0) {
        return severityDiff;
      }

      const timeDiff = getEventTime(right.event) - getEventTime(left.event);
      return timeDiff === 0 ? left.index - right.index : timeDiff;
    })
    .map(({ event }) => event);

export const getOverviewAttentionEvents = (
  events: readonly AdminAttentionEvent[],
): AdminAttentionEvent[] =>
  getSortedAttentionEvents(events).slice(0, ADMIN_OVERVIEW_ATTENTION_EVENTS_LIMIT);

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

export const getRecentEventsPage = (
  events: readonly AdminRecentEvent[],
  page: number,
): AdminRecentEvent[] =>
  getSortedRecentEvents(events).slice(
    0,
    Math.max(1, page) * ADMIN_EVENTS_PAGE_SIZE,
  );

export const getOverviewRecentEvents = (
  events: readonly AdminRecentEvent[],
): AdminRecentEvent[] =>
  getSortedRecentEvents(
    events.filter((event) => event.showInOverview !== false),
  ).slice(0, ADMIN_OVERVIEW_RECENT_EVENTS_LIMIT);
