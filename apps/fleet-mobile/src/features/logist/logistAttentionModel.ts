import type {
  OrderAttentionChange,
  OrderAttentionReason,
  OrderAttentionReasonCode,
  OrderListItem,
} from '@/services/orders/ordersModel';
import {
  formatUrgentRejectionDisplayReason,
} from '../../services/orders/urgentRejectionPresentation.ts';

const changedValueLabels = {
  cemetery_procession: 'Процесія на кладовище',
  cremation_transit: 'Транзит на кремацію',
  home_carry_out: 'Винос з дому',
  mortuary_pickup: 'Забір у морг',
  planned: 'Планово',
  standard: 'Стандарт',
  urgent: 'Терміново',
  vip: 'VIP',
} as const;

const formatDate = (value: string) => new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Kyiv',
}).format(new Date(value));

const formatTime = (value: string) => new Intl.DateTimeFormat('uk-UA', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Kyiv',
}).format(new Date(value));

const formatConflictDay = (value: string) => new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'Europe/Kyiv',
}).format(new Date(value));

/** The backend supplies the exact overlap, not just a conflicting order duration. */
const getAssignmentConflictDescription = (reason: OrderAttentionReason) => {
  const conflictingOrderNumber = getDetailString(reason, 'conflictingOrderNumber');
  const conflictStartAt = getDetailString(reason, 'conflictStartAt');
  const conflictEndAt = getDetailString(reason, 'conflictEndAt');
  if (!conflictingOrderNumber) return attentionDetailDescriptions.assignment_conflict;
  if (!conflictStartAt || !conflictEndAt) {
    return `Перетинається із замовленням ${conflictingOrderNumber}.`;
  }

  const start = new Date(conflictStartAt);
  const end = new Date(conflictEndAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    return `Перетинається із замовленням ${conflictingOrderNumber}.`;
  }

  const startDay = formatConflictDay(conflictStartAt);
  const endDay = formatConflictDay(conflictEndAt);
  const interval = startDay === endDay
    ? `${startDay}, ${formatTime(conflictStartAt)}–${formatTime(conflictEndAt)}`
    : `${startDay}, ${formatTime(conflictStartAt)} – ${endDay}, ${formatTime(conflictEndAt)}`;
  return `Перетинається із замовленням ${conflictingOrderNumber}.\nПеретин: ${interval}.`;
};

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

const urgentResponseIdentityCodes = new Set<OrderAttentionReason['code']>([
  'driver_confirmation_timeout',
  'driver_rejected',
  'resource_unavailable',
]);

const breakdownReasonLabels: Record<string, string> = {
  accident: 'ДТП',
  electrical: 'Електрообладнання',
  engine: 'Двигун',
  other: 'Інша причина',
  wheel: 'Колесо',
};

const vehicleClassDisplayLabels = new Set(['Стандартний', 'Стандарт', 'VIP']);

const getRejectedVehicleName = (
  vehicle: { boardNumber: string | null; model: string | null; plateNumber: string | null } | null,
) => {
  if (!vehicle) return null;
  const model = vehicle.model?.trim();
  if (model && !vehicleClassDisplayLabels.has(model)) return model;
  return vehicle.boardNumber ?? vehicle.plateNumber ?? model ?? null;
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

const changedFieldLabels: Record<string, string> = {
  deceasedWeightKg: 'Вага',
  destinationAddress: 'Адреса доставки',
  dispatcherComment: 'Коментар диспетчера',
  operationType: 'Тип операції',
  pickupAddress: 'Адреса подачі',
  priority: 'Пріоритет',
  scheduledAt: 'Час виконання',
  serviceClass: 'Клас обслуговування',
};

const getDetailString = (reason: OrderAttentionReason, key: string) => {
  const value = reason.details?.[key];
  if (Array.isArray(value) && value.every((item): item is string => typeof item === 'string')) {
    const joined = value.map((item) => item.trim()).filter(Boolean).join(', ');
    return joined || null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
};

/** `manual_attention` predates the dedicated in-progress command. Its action
 * field keeps the HTTP contract backwards-compatible while preserving the
 * distinct wording for a problem actually reported during a live trip. */
const isInProgressProblemReport = (reason: OrderAttentionReason) =>
  reason.code === 'manual_attention'
  && getDetailString(reason, 'action') === 'in_progress_problem_reported';

const getChangedFieldCodes = (reason: OrderAttentionReason) => {
  const value = reason.details?.changedFields;
  const fields = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];

  return fields
    .map((field) => field.trim())
    .filter(Boolean);
};

const formatChangedValue = (field: string, value: OrderAttentionChange['before']) => {
  if (value === null || value === '') return 'Не вказано';
  if (field === 'priority' && (value === 'planned' || value === 'urgent')) {
    return changedValueLabels[value];
  }
  if (field === 'serviceClass' && (value === 'standard' || value === 'vip')) {
    return changedValueLabels[value];
  }
  if (field === 'operationType' && value in changedValueLabels) {
    return changedValueLabels[value as keyof typeof changedValueLabels];
  }
  if (field === 'scheduledAt' && typeof value === 'string') {
    return `${formatDate(value)} ${formatTime(value)}`;
  }
  if (field === 'deceasedWeightKg' && typeof value === 'number') {
    return `${value} кг`;
  }
  return String(value);
};

const getChangedValues = (reason: OrderAttentionReason) => {
  const value = reason.details?.changes;
  if (!Array.isArray(value)) return [];
  return value.filter((change): change is OrderAttentionChange => (
    typeof change === 'object'
      && change !== null
      && typeof change.field === 'string'
      && (change.before === null || typeof change.before === 'string' || typeof change.before === 'number')
      && (change.after === null || typeof change.after === 'string' || typeof change.after === 'number')
  ));
};

/** Human-readable changed fields for the order detail attention block. */
export const getAttentionChangedFieldsText = (reason: OrderAttentionReason) => {
  if (reason.code !== 'order_changed') return null;

  const changedValues = getChangedValues(reason);
  if (changedValues.length > 0) {
    const valueFields = new Set(changedValues.map((change) => change.field));
    const valueLines = changedValues.map((change) => {
      const label = changedFieldLabels[change.field] ?? change.field;
      return `${label}: ${formatChangedValue(change.field, change.before)} → ${formatChangedValue(change.field, change.after)}`;
    });
    const missingValueLines = getChangedFieldCodes(reason)
      .filter((field) => !valueFields.has(field))
      .map((field) => changedFieldLabels[field] ?? field);
    return `Змінено:\n${[...valueLines, ...missingValueLines].map((line) => `• ${line}`).join('\n')}`;
  }

  const labels = getChangedFieldCodes(reason).map(
    (field) => changedFieldLabels[field] ?? field,
  );
  return labels.length > 0 ? `Змінено: ${labels.join(', ')}` : null;
};

/** Full active-reason text for card accessibility; the visual card keeps one primary badge. */
export const getAttentionAccessibilityText = (
  reasons: readonly OrderAttentionReason[],
) => reasons.map((reason) => {
  const presentation = getAttentionPresentation(reason);
  const unavailableVehicle = presentation.resourceUnavailable;
  if (unavailableVehicle) {
    const vehicleText = unavailableVehicle.vehicle.name ?? 'Не вказано';
    const breakdownText = unavailableVehicle.breakdownReason
      ? ` Причина несправності: ${unavailableVehicle.breakdownReason}.`
      : '';
    return `${presentation.title}. ${unavailableVehicle.description} Борт: ${vehicleText}. Водій: ${unavailableVehicle.driverName ?? 'Не вказано'}.${breakdownText}`;
  }
  const rejection = presentation.urgentDriverRejection;
  if (rejection) {
    const vehicleText = rejection.vehicle.name ?? 'Не вказано';
    return `${presentation.title}. ${presentation.description} Борт: ${vehicleText}. Водій: ${rejection.driverName ?? 'Не вказано'}. Причина відмови: ${rejection.reason}.`;
  }
  const changedFieldsText = getAttentionChangedFieldsText(reason);
  const vehicleText = presentation.rejectedVehicle
    ? [presentation.rejectedVehicle.boardNumber, presentation.rejectedVehicle.model]
      .filter(Boolean)
      .join(' · ') || presentation.rejectedVehicle.plateNumber
    : null;
  const rejectedVehicleText = vehicleText ? ` Борт: ${vehicleText}.` : '';
  const driverText = presentation.driverName ? ` Відмовився: ${presentation.driverName}.` : '';
  if (changedFieldsText) return `${presentation.title}.${rejectedVehicleText}${driverText} ${changedFieldsText}`;
  return `${presentation.title}.${rejectedVehicleText}${driverText} ${presentation.description}`;
}).join('. ');

export const getAttentionPresentation = (reason: OrderAttentionReason) => {
  const inProgressProblemReport = isInProgressProblemReport(reason);
  const rejectionReason = getDetailString(reason, 'driverRejectionReason');
  const hasUrgentResponseIdentity = urgentResponseIdentityCodes.has(reason.code);
  const driverName = hasUrgentResponseIdentity
    ? getDetailString(reason, 'driverName')
    : null;
  const driverComment = getDetailString(reason, 'driverComment');
  const driverRejectionReasonLabel = reason.code === 'driver_rejected'
    ? formatUrgentRejectionDisplayReason(rejectionReason, driverComment)
    : null;
  const rejectedVehicle = hasUrgentResponseIdentity
    ? {
      boardNumber: getDetailString(reason, 'vehicleBoardNumber'),
      model: getDetailString(reason, 'vehicleModel'),
      plateNumber: getDetailString(reason, 'vehiclePlateNumber'),
    }
    : null;
  const urgentDriverRejectionReason = reason.code === 'driver_rejected'
    ? formatUrgentRejectionDisplayReason(rejectionReason, driverComment)
    : reason.code === 'driver_confirmation_timeout'
      ? 'Час на відповідь минув'
      : null;
  const urgentDriverRejection = urgentDriverRejectionReason
    ? {
      driverName,
      reason: urgentDriverRejectionReason,
      vehicle: {
        name: getRejectedVehicleName(rejectedVehicle),
      },
    }
    : null;
  const breakdownReason = getDetailString(reason, 'breakdownReason');
  const resourceUnavailable = reason.code === 'resource_unavailable'
    ? {
      breakdownReason: breakdownReason
        ? breakdownReasonLabels[breakdownReason] ?? breakdownReason
        : null,
      description: attentionDetailDescriptions[reason.code],
      driverName,
      vehicle: {
        name: getRejectedVehicleName(rejectedVehicle),
      },
    }
    : null;
  const description = reason.code === 'assignment_conflict'
    ? getAssignmentConflictDescription(reason)
    : reason.code === 'resource_unavailable' && breakdownReason
      ? `${attentionDetailDescriptions[reason.code]} Тип проблеми: ${breakdownReasonLabels[breakdownReason] ?? breakdownReason}.`
      : attentionDetailDescriptions[reason.code];

  return {
    action: inProgressProblemReport
      ? 'Контролювати виконання рейсу.'
      : attentionActions[reason.code],
    description: inProgressProblemReport
      ? 'Логіст повідомив про проблему. Рейс залишається активним, доки його не завершить водій або замовлення не буде скасовано.'
      : description,
    driverComment,
    driverName,
    driverRejectionReasonLabel,
    rejectedVehicle,
    shortLabel: inProgressProblemReport
      ? 'Проблема під час виконання'
      : attentionShortLabels[reason.code],
    title: inProgressProblemReport
      ? 'Логіст повідомив про проблему під час виконання'
      : attentionDetailTitles[reason.code],
    urgentDriverRejection,
    resourceUnavailable,
  };
};

/** Compact copy for the reassignment conditions screen; identity stays on order details. */
export const getLogistConditionsAttentionContent = (reason: OrderAttentionReason) => {
  const presentation = getAttentionPresentation(reason);
  return {
    code: reason.code,
    description: getAttentionChangedFieldsText(reason)
      ?? presentation.resourceUnavailable?.description
      ?? presentation.description,
    title: presentation.title,
  };
};

const attentionPriority: Record<OrderAttentionReasonCode, number> = {
  pickup_overdue: 80,
  resource_unavailable: 70,
  driver_rejected: 60,
  driver_confirmation_timeout: 60,
  assignment_conflict: 50,
  order_changed: 40,
  manual_attention: 30,
  pickup_soon: 20,
};

const isTimeAttentionReason = (reason: Pick<OrderAttentionReason, 'code'>) =>
  reason.code === 'pickup_overdue' || reason.code === 'pickup_soon';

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

const sortAttentionReasonsByPriority = (reasons: readonly OrderAttentionReason[]) =>
  [...reasons].sort((left, right) =>
    attentionPriority[right.code] - attentionPriority[left.code]
    || Date.parse(right.detectedAt) - Date.parse(left.detectedAt),
  );

const isWaitingForLogist = (order: Pick<OrderListItem, 'status'>) =>
  order.status === 'created' || order.status === 'waiting_logist';

/** A scheduled/confirmed board has already taken operational ownership. */
const hasActiveAssignmentForPickupSoon = (
  order: Pick<OrderListItem, 'assignment' | 'status'>,
) => order.status === 'in_progress'
  || (
    order.status === 'assigned'
    && (order.assignment?.status === 'scheduled' || order.assignment?.status === 'confirmed')
  );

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
 * Time attention belongs to the current pickup time, not to the historic
 * record which first created it. A dispatcher reschedule may reach the client
 * before the backend worker has resolved the old reason, so never show a
 * reason whose condition is no longer true for the received `scheduledAt`.
 */
const isCurrentTimeAttentionReason = (
  reason: OrderAttentionReason,
  now: number,
  scheduledAt: number,
  hasActiveAssignment: boolean,
) => {
  if (!isTimeAttentionReason(reason) || !Number.isFinite(scheduledAt)) return true;

  return reason.code === 'pickup_overdue'
    ? scheduledAt <= now
    : !hasActiveAssignment
      && scheduledAt > now
      && scheduledAt <= now + SCHEDULED_SOON_WINDOW_MS;
};

/**
 * Shared display projection for every management surface. It normalizes stale
 * time-based reasons, keeps independent active reasons together and derives a
 * missing time reason when the backend/mock projection has not materialized it.
 */
export const getSynchronizedActiveAttentionReasons = (
  order: Pick<OrderListItem, 'assignment' | 'attentionReasons' | 'priority' | 'scheduledAt' | 'status'>,
  now = Date.now(),
) => {
  const scheduledAt = Date.parse(order.scheduledAt);
  const isTerminal = order.status === 'completed' || order.status === 'cancelled';
  const hasActiveAssignment = hasActiveAssignmentForPickupSoon(order);
  const normalizedReasons = (order.attentionReasons ?? []).map((reason) =>
    normalizeTimeAttentionReason(reason, now, scheduledAt, isTerminal))
    .filter((reason) => !(isTerminal && isTimeAttentionReason(reason)))
    .filter((reason) => isCurrentTimeAttentionReason(reason, now, scheduledAt, hasActiveAssignment));
  let activeReasons = getLatestActiveAttentionReasons(normalizedReasons);

  // A stale server/mock projection must never expose both time reasons.
  if (activeReasons.some((reason) => reason.code === 'pickup_overdue')) {
    activeReasons = activeReasons.filter((reason) => reason.code !== 'pickup_soon');
  }

  const needsUrgentResourceTimeAttention = activeReasons.some(
    (reason) => reason.code === 'resource_unavailable',
  );
  if (
    !isTerminal
    && (
      order.priority !== 'urgent'
      || (needsUrgentResourceTimeAttention && scheduledAt > now)
    )
    && Number.isFinite(scheduledAt)
  ) {
    const hasTimeReason = activeReasons.some(isTimeAttentionReason);
    const derivedTimeReason = scheduledAt <= now
      ? getTimeAttentionReason('pickup_overdue', now, scheduledAt)
      : !hasActiveAssignment && scheduledAt <= now + SCHEDULED_SOON_WINDOW_MS
        ? getTimeAttentionReason('pickup_soon', now, scheduledAt)
        : null;
    if (!hasTimeReason && derivedTimeReason) {
      activeReasons = [...activeReasons, derivedTimeReason];
    }
  }

  if (activeReasons.length === 0 && !isWaitingForLogist(order)) {
    return [];
  }

  return sortAttentionReasonsByPriority(activeReasons);
};

export const getPrimarySynchronizedAttentionReason = (
  order: Pick<OrderListItem, 'assignment' | 'attentionReasons' | 'priority' | 'scheduledAt' | 'status'>,
  now = Date.now(),
) => getPrimaryActiveAttentionReason(getSynchronizedActiveAttentionReasons(order, now));
