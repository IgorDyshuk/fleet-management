import { getDispatcherInAppNotifications } from '../../../../fleet-mobile/src/features/dispatcher/dispatcherInAppNotifications.ts';
import type { OrderListItem, OrderAttentionReason } from './domain';

export const notificationExamples = [
  ['assigned', 'Борт призначено'], ['reassigned', 'Борт перепризначено'],
  ['accepted', 'Водій підтвердив рейс'], ['driver_rejected', 'Водій відмовив'],
  ['driver_confirmation_timeout', 'Водій не відповів'], ['resource_unavailable', 'Борт недоступний · 1 замовлення'],
  ['breakdown', 'Борт недоступний · кілька замовлень'], ['pickup_soon', 'Скоро подача без борта'],
  ['pickup_overdue', 'Подача без борта'], ['cancelled', 'Замовлення скасовано'], ['completed', 'Рейс завершено'],
] as const;
export type NotificationExample = typeof notificationExamples[number][0];

/** Feed before/after projections through the real mobile policy, not copied texts. */
export function createNotificationExample(kind: NotificationExample, source: OrderListItem, boardSource: OrderListItem) {
  const before = structuredClone(source);
  before.status = 'waiting_logist'; before.priority = 'urgent'; before.attentionReasons = [];
  before.assignedVehicle = null; before.assignment = null;
  const after = structuredClone(before);
  after.version = (before.version ?? 1) + 1;
  if (kind === 'assigned' || kind === 'reassigned') {
    if (kind === 'reassigned') before.assignedVehicle = { ...boardSource.assignedVehicle!, id: 'preview-previous-board' };
    after.assignedVehicle = boardSource.assignedVehicle;
    after.assignment = boardSource.assignment;
  } else if (kind === 'accepted') {
    before.assignment = { ...boardSource.assignment!, status: 'pending_driver' };
    after.assignment = { ...boardSource.assignment!, status: 'confirmed' };
  } else if (kind === 'cancelled' || kind === 'completed') after.status = kind;
  else {
    const code = kind === 'breakdown' ? 'resource_unavailable' : kind;
    const reason: OrderAttentionReason = {
      code, detectedAt: new Date().toISOString(), resolvedAt: null, resolvedBy: null,
      source: 'system', summary: '', details: code === 'resource_unavailable' ? {
        incidentId: 'preview-breakdown', vehicleId: boardSource.assignedVehicle!.id,
        vehicleBoardNumber: boardSource.assignedVehicle!.boardNumber,
        vehiclePlateNumber: boardSource.assignedVehicle!.plateNumber ?? '',
      } : null,
    };
    after.attentionReasons = [reason];
  }
  const previous = { [before.id]: before };
  const next = { [after.id]: after };
  if (kind === 'breakdown') {
    // Second affected order is an existing fixture, so its navigation is valid.
    previous[boardSource.id] = { ...structuredClone(boardSource), attentionReasons: [] };
    next[boardSource.id] = { ...structuredClone(boardSource), assignedVehicle: null, attentionReasons: after.attentionReasons };
  }
  return getDispatcherInAppNotifications(previous, next);
}
