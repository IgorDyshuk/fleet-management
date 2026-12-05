import { formatStoredBreakdownDescription } from '../fleet/breakdownReasons.ts';

import type { AdminAttentionEvent } from './adminOverviewModel';
import { getAdminAttentionDescription } from './adminPickupOverdue.ts';

export interface AdminAttentionEventDetailPresentation {
  actorText: string | null;
  actorRoleText: string | null;
  badge: string;
  comment: string | null;
  detectedText: string;
  driverName: string | null;
  driverPhone: string | null;
  problem: string;
  repairReasonText: string | null;
  statusSetByText: string | null;
  subtitle: string;
  timeLabel: string;
  title: string;
  updatedText: string | null;
  vehicleId: string | null;
}

const normalizeText = (value: string) => value.trim().replace(/\s+/g, ' ');

const normalizeComparable = (value: string) =>
  normalizeText(value).toLocaleLowerCase('uk-UA');

const formatDateTime = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return normalizeText(value);
  }

  return date.toLocaleString('uk-UA', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

const splitProblemAndComment = (value: string) => {
  const formatted = formatStoredBreakdownDescription(value);
  const separatorIndex = formatted.indexOf(':');

  if (separatorIndex === -1) {
    return {
      comment: null,
      problem: formatted,
    };
  }

  const problem = normalizeText(formatted.slice(0, separatorIndex));
  const comment = normalizeText(formatted.slice(separatorIndex + 1));

  return {
    comment: comment.length > 0 ? comment : null,
    problem: problem.length > 0 ? problem : formatted,
  };
};

const getVehicleTitle = (event: AdminAttentionEvent) => {
  const registrationNumber = event.vehicle?.registrationNumber?.trim();
  if (registrationNumber) {
    return `Борт ${registrationNumber}`;
  }

  return event.title;
};

const getSubtitle = (event: AdminAttentionEvent) => {
  if (event.targetType === 'vehicle') {
    const badge = normalizeComparable(event.badge);
    const description = normalizeComparable(event.description);
    if (
      badge.includes('ремонт') ||
      description.includes('ремонт') ||
      description.includes('maintenance')
    ) {
      return 'Тимчасово недоступний';
    }
  }

  return event.description;
};

const getComment = (
  event: AdminAttentionEvent,
  problem: string,
  splitComment: string | null,
) => {
  const candidates = [event.comment, splitComment]
    .map((value) => (value ? normalizeText(value) : null))
    .filter((value): value is string => Boolean(value));
  const normalizedProblem = normalizeComparable(problem);

  for (const candidate of candidates) {
    const formatted = formatStoredBreakdownDescription(candidate);
    if (normalizeComparable(formatted) !== normalizedProblem) {
      return formatted;
    }
  }

  return null;
};

const isRepairEvent = (event: AdminAttentionEvent) => {
  if (event.targetType !== 'vehicle') {
    return false;
  }

  const badge = normalizeComparable(event.badge);
  const description = normalizeComparable(event.description);
  const problem = event.problem ? normalizeComparable(event.problem) : '';

  return (
    badge.includes('ремонт') ||
    description.includes('ремонт') ||
    description.includes('breakdown') ||
    description.includes('maintenance') ||
    problem.includes('ремонт')
  );
};

const getStatusSetByText = (
  actorName: string | null,
  actorRoleText: string | null,
) => {
  if (actorRoleText) {
    return actorRoleText;
  }

  if (actorName) {
    return 'Користувач системи';
  }

  return null;
};

export const getAdminAttentionEventDetailPresentation = (
  event: AdminAttentionEvent,
  now = Date.now(),
): AdminAttentionEventDetailPresentation => {
  const description = getAdminAttentionDescription(event, now);
  const problemSource = event.pickupOverdue ? description : event.problem ?? description;
  const { comment: splitComment, problem } = splitProblemAndComment(problemSource);
  const comment = getComment(event, problem, splitComment);
  const actorText = event.actorName ? normalizeText(event.actorName) : null;
  const actorRoleText = event.actorRole ? normalizeText(event.actorRole) : null;
  const repairReasonText = isRepairEvent(event) ? problem : null;

  return {
    actorRoleText,
    actorText,
    badge: event.badge,
    comment,
    detectedText: formatDateTime(event.occurredAt),
    driverName: event.driver?.fullName
      ? normalizeText(event.driver.fullName)
      : null,
    driverPhone: event.driver?.phone ? normalizeText(event.driver.phone) : null,
    problem,
    repairReasonText,
    statusSetByText: getStatusSetByText(actorText, actorRoleText),
    subtitle: event.pickupOverdue ? description : getSubtitle(event),
    timeLabel: event.elapsed,
    title: getVehicleTitle(event),
    updatedText: event.updatedAt ? formatDateTime(event.updatedAt) : null,
    vehicleId: event.targetType === 'vehicle' ? event.targetId : null,
  };
};
