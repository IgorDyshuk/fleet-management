import type { UrgentRejectionReason } from '@project-fleet/shared';

export const urgentDriverRejectionOptions = [
  { value: 'cannot_arrive_on_time', label: 'Не встигаю за часом' },
  { value: 'order_conditions_mismatch', label: 'Умови замовлення не підходять' },
  { value: 'driver_unavailable', label: 'Не можу виконати зараз' },
  { value: 'vehicle_problem', label: 'Проблема з бортом' },
  { value: 'other', label: 'Інша причина' },
] as const satisfies readonly {
  value: Exclude<UrgentRejectionReason, 'cannot_complete' | 'timeout'>;
  label: string;
}[];

const urgentRejectionLabels: Record<UrgentRejectionReason, string> = {
  cannot_arrive_on_time: 'Не встигаю за часом',
  cannot_complete: 'Не можу виконати рейс',
  driver_unavailable: 'Не можу виконати зараз',
  order_conditions_mismatch: 'Умови замовлення не підходять',
  other: 'Інша причина',
  timeout: 'Час на відповідь минув',
  vehicle_problem: 'Проблема з бортом',
};

export const formatUrgentRejectionReason = (reason: string | null | undefined) =>
  reason && reason in urgentRejectionLabels
    ? urgentRejectionLabels[reason as UrgentRejectionReason]
    : 'Причину не вказано';

export const formatUrgentRejectionDisplayReason = (
  reason: string | null | undefined,
  comment: string | null | undefined,
) => {
  const customReason = comment?.trim();
  return reason === 'other' && customReason
    ? customReason
    : formatUrgentRejectionReason(reason);
};
