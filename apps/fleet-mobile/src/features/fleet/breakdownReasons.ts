import type { BreakdownReason } from '@project-fleet/shared';

export const breakdownReasonOptions = [
  { value: 'engine', label: 'Двигун' },
  { value: 'wheel', label: 'Колесо' },
  { value: 'accident', label: 'ДТП' },
  { value: 'electrical', label: 'Електрообладнання' },
  { value: 'other', label: 'Інша причина' },
] as const satisfies readonly { value: BreakdownReason; label: string }[];

const breakdownReasonLabels: Record<BreakdownReason, string> = Object.fromEntries(
  breakdownReasonOptions.map((option) => [option.value, option.label]),
) as Record<BreakdownReason, string>;

export const getBreakdownReasonLabel = (reason: BreakdownReason) =>
  breakdownReasonLabels[reason];

export const formatBreakdownDescription = (
  reason: BreakdownReason,
  comment = '',
) => {
  const normalizedComment = comment.trim().replace(/\s+/g, ' ');
  const label = getBreakdownReasonLabel(reason);

  return normalizedComment ? `${label}: ${normalizedComment}` : label;
};
