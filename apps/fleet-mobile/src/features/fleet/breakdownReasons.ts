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

const breakdownReasonAliases: Record<BreakdownReason, readonly string[]> = {
  accident: ['ДТП'],
  electrical: ['Електрообладнання'],
  engine: ['Двигун', 'Двигатель'],
  other: ['Інша причина'],
  wheel: ['Колесо'],
};

const normalizeReasonText = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk-UA');

const isDuplicateReasonText = (reason: BreakdownReason, value: string) => {
  const normalized = normalizeReasonText(value);
  return breakdownReasonAliases[reason].some(
    (alias) => normalizeReasonText(alias) === normalized,
  );
};

const findReasonForDisplayText = (value: string) => {
  const normalized = normalizeReasonText(value);
  return breakdownReasonOptions.find((option) =>
    breakdownReasonAliases[option.value].some(
      (alias) => normalizeReasonText(alias) === normalized,
    ),
  )?.value;
};

export const formatBreakdownDescription = (
  reason: BreakdownReason,
  comment = '',
) => {
  const normalizedComment = comment.trim().replace(/\s+/g, ' ');
  const label = getBreakdownReasonLabel(reason);

  if (normalizedComment && isDuplicateReasonText(reason, normalizedComment)) {
    return label;
  }

  return normalizedComment ? `${label}: ${normalizedComment}` : label;
};

export const formatStoredBreakdownDescription = (description: string) => {
  const normalizedDescription = description.trim().replace(/\s+/g, ' ');
  const separatorIndex = normalizedDescription.indexOf(':');

  if (separatorIndex === -1) {
    const reason = findReasonForDisplayText(normalizedDescription);
    return reason ? getBreakdownReasonLabel(reason) : normalizedDescription;
  }

  const prefix = normalizedDescription.slice(0, separatorIndex);
  const suffix = normalizedDescription.slice(separatorIndex + 1);
  const reason = findReasonForDisplayText(prefix);

  if (!reason) {
    return normalizedDescription;
  }

  return isDuplicateReasonText(reason, suffix)
    ? getBreakdownReasonLabel(reason)
    : `${getBreakdownReasonLabel(reason)}: ${suffix.trim().replace(/\s+/g, ' ')}`;
};

export const getBreakdownRequestComment = (
  reason: BreakdownReason,
  comment = '',
) => {
  const normalizedComment = comment.trim().replace(/\s+/g, ' ');

  if (normalizedComment) {
    return normalizedComment;
  }

  return reason === 'other' ? '' : getBreakdownReasonLabel(reason);
};
