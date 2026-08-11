import type {
  OrderAttentionReason,
  OrderAttentionReasonCode,
  OrderListItem,
} from '@/services/orders/ordersModel';

const SCHEDULED_SOON_WINDOW_MS = 2 * 60 * 60 * 1_000;

export const attentionShortLabels: Record<OrderAttentionReasonCode, string> = {
  assignment_conflict: 'Конфлікт графіка',
  driver_confirmation_timeout: 'Без відповіді',
  driver_rejected: 'Водій відмовив',
  manual_attention: 'Нове призначення',
  order_changed: 'Зміни замовлення',
  pickup_overdue: 'Подача минула',
  pickup_soon: 'Скоро подача',
  resource_unavailable: 'Борт недоступний',
};

const driverReasonLabels: Record<string, string> = {
  cannot_arrive_on_time: 'Не встигаю до часу подачі',
  cannot_complete: 'Не може виконати рейс',
  driver_unavailable: 'Не можу виконати зараз',
  order_conditions_mismatch: 'Умови замовлення не підходять',
  other: 'Інша причина',
  vehicle_problem: 'Проблема з бортом',
};

const breakdownReasonLabels: Record<string, string> = {
  accident: 'ДТП',
  electrical: 'Електрообладнання',
  engine: 'Двигун',
  other: 'Інша причина',
  wheel: 'Колесо',
};

const attentionDetailTitles: Record<OrderAttentionReasonCode, string> = {
  assignment_conflict: 'Призначення конфліктує з графіком',
  driver_confirmation_timeout: 'Водій не підтвердив готовність',
  driver_rejected: 'Водій не прийняв термінове замовлення',
  manual_attention: 'Попереднє призначення завершено',
  order_changed: 'Критичні дані замовлення змінилися',
  pickup_overdue: 'Час подачі вже минув',
  pickup_soon: 'До подачі залишилося менше двох годин',
  resource_unavailable: 'Призначений борт більше недоступний',
};

const attentionDetailDescriptions: Record<OrderAttentionReasonCode, string> = {
  assignment_conflict: 'Обраний часовий інтервал перетинається з іншим призначенням.',
  driver_confirmation_timeout: 'Водій не відповів протягом п’яти хвилин після призначення.',
  driver_rejected: 'Потрібно врахувати причину відмови та обрати інший доступний борт.',
  manual_attention: 'Замовлення потрібно закріпити за іншим бортом. Збережені умови залишилися в чернетці.',
  order_changed: 'Після призначення змінилися дані, які можуть впливати на доступність борта.',
  pickup_overdue: 'Час подачі вже минув. Потрібен контроль фактичного виконання.',
  pickup_soon: 'До часу подачі залишилося менше двох годин. Потрібен контроль готовності до виконання.',
  resource_unavailable: 'Потрібно перевірити ресурс і призначити інший доступний борт.',
};

const attentionActions: Record<OrderAttentionReasonCode, string> = {
  assignment_conflict: 'Перевірити графік або змінити борт.',
  driver_confirmation_timeout: 'Призначити інший борт.',
  driver_rejected: 'Перевірити причину та призначити інший борт.',
  manual_attention: 'Перевірити умови або одразу обрати інший борт.',
  order_changed: 'Підтвердити поточний борт або змінити призначення.',
  pickup_overdue: 'Перевірити стан виконання призначеного борта.',
  pickup_soon: 'Перевірити готовність призначеного борта.',
  resource_unavailable: 'Обрати інший доступний борт.',
};

const getDetailString = (reason: OrderAttentionReason, key: string) => {
  const value = reason.details?.[key];
  if (Array.isArray(value) && value.every((item): item is string => typeof item === 'string')) {
    return value.join(', ');
  }
  return typeof value === 'string' ? value : null;
};

export const getAttentionPresentation = (reason: OrderAttentionReason) => {
  const rejectionReason = getDetailString(reason, 'driverRejectionReason');
  const driverComment = getDetailString(reason, 'driverComment');
  const breakdownReason = getDetailString(reason, 'breakdownReason');
  const description = reason.code === 'driver_rejected' && rejectionReason
    ? `${attentionDetailDescriptions[reason.code]} Причина: ${driverReasonLabels[rejectionReason] ?? rejectionReason}.`
    : reason.code === 'resource_unavailable' && breakdownReason
      ? `${attentionDetailDescriptions[reason.code]} Тип проблеми: ${breakdownReasonLabels[breakdownReason] ?? breakdownReason}.`
      : attentionDetailDescriptions[reason.code];

  return {
    action: attentionActions[reason.code],
    description,
    driverComment,
    shortLabel: attentionShortLabels[reason.code],
    title: attentionDetailTitles[reason.code],
  };
};

const attentionPriority: Record<OrderAttentionReasonCode, number> = {
  pickup_overdue: 80,
  resource_unavailable: 70,
  driver_rejected: 60,
  driver_confirmation_timeout: 60,
  assignment_conflict: 50,
  pickup_soon: 40,
  order_changed: 30,
  manual_attention: 20,
};

export const isDriverConfirmationReason = (reason: Pick<OrderAttentionReason, 'code'>) =>
  reason.code === 'driver_confirmation_timeout'
  || reason.code === 'driver_rejected';

const attentionGroupKey = (reason: OrderAttentionReason) =>
  isDriverConfirmationReason(reason) ? 'driver_confirmation' : reason.code;

/** Return one latest unresolved attention reason per operational group for compact UI. */
export const getLatestActiveAttentionReasons = (
  reasons: readonly OrderAttentionReason[] | undefined,
) => {
  const latestByCode = new Map<string, OrderAttentionReason>();

  for (const reason of reasons ?? []) {
    if (reason.resolvedAt !== null) continue;
    const previous = latestByCode.get(attentionGroupKey(reason));
    if (!previous || Date.parse(reason.detectedAt) >= Date.parse(previous.detectedAt)) {
      latestByCode.set(attentionGroupKey(reason), reason);
    }
  }

  return [...latestByCode.values()].sort(
    (left, right) => Date.parse(right.detectedAt) - Date.parse(left.detectedAt),
  );
};

export const getPrimaryActiveAttentionReason = (
  reasons: readonly OrderAttentionReason[] | undefined,
) => getLatestActiveAttentionReasons(reasons).sort((left, right) =>
  attentionPriority[right.code] - attentionPriority[left.code]
  || Date.parse(right.detectedAt) - Date.parse(left.detectedAt),
)[0] ?? null;

const isWaitingForLogist = (order: Pick<OrderListItem, 'status'>) =>
  order.status === 'created' || order.status === 'waiting_logist';

const getTimeAttentionReason = (
  code: 'pickup_overdue' | 'pickup_soon',
  now: number,
  scheduledAt: number,
): OrderAttentionReason => ({
  code,
  detectedAt: new Date(now).toISOString(),
  details: code === 'pickup_overdue'
    ? {
        overdueMinutes: Math.max(0, Math.floor((now - scheduledAt) / 60_000)),
      }
    : {
        minutesUntilPickup: Math.max(0, Math.ceil((scheduledAt - now) / 60_000)),
      },
  resolvedAt: null,
  resolvedBy: null,
  source: 'system',
  summary: code === 'pickup_overdue' ? 'Час подачі вже минув' : 'Скоро час подачі',
});

const normalizeTimeAttentionReason = (
  reason: OrderAttentionReason,
  now: number,
  scheduledAt: number,
  isTerminal: boolean,
) => {
  if (
    isTerminal
    || reason.resolvedAt !== null
    || reason.code !== 'pickup_soon'
    || !Number.isFinite(scheduledAt)
    || scheduledAt > now
  ) {
    return reason;
  }

  return {
    ...reason,
    code: 'pickup_overdue' as const,
    details: {
      ...(reason.details ?? {}),
      overdueMinutes: Math.max(0, Math.floor((now - scheduledAt) / 60_000)),
    },
    summary: 'Час подачі вже минув',
  };
};

/**
 * Shared display projection for every management surface. It normalizes stale
 * time-based reasons and derives the same waiting-order time reason when the
 * backend/mock projection has not materialized it yet.
 */
export const getSynchronizedActiveAttentionReasons = (
  order: Pick<OrderListItem, 'attentionReasons' | 'priority' | 'scheduledAt' | 'status'>,
  now = Date.now(),
) => {
  const scheduledAt = Date.parse(order.scheduledAt);
  const isTerminal = order.status === 'completed' || order.status === 'cancelled';
  const normalizedReasons = (order.attentionReasons ?? []).map((reason) =>
    normalizeTimeAttentionReason(reason, now, scheduledAt, isTerminal));
  const activeReasons = getLatestActiveAttentionReasons(normalizedReasons);

  if (activeReasons.length > 0) {
    return activeReasons;
  }

  if (!isWaitingForLogist(order) || order.priority === 'urgent' || !Number.isFinite(scheduledAt)) {
    return [];
  }

  if (scheduledAt <= now) {
    return [getTimeAttentionReason('pickup_overdue', now, scheduledAt)];
  }
  if (scheduledAt <= now + SCHEDULED_SOON_WINDOW_MS) {
    return [getTimeAttentionReason('pickup_soon', now, scheduledAt)];
  }

  return [];
};

export const getPrimarySynchronizedAttentionReason = (
  order: Pick<OrderListItem, 'attentionReasons' | 'priority' | 'scheduledAt' | 'status'>,
  now = Date.now(),
) => getPrimaryActiveAttentionReason(getSynchronizedActiveAttentionReasons(order, now));
