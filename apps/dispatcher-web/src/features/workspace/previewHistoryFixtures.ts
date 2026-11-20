import type {
  OrderHistoryActorRole, OrderHistoryChange, OrderHistoryEntry,
  OrderHistoryEventType, OrderListItem,
} from '../../../../fleet-mobile/src/services/orders/ordersModel.ts';

export const PREVIEW_HISTORY_ORDER_ID = 'mock-order-1253';

/** Independent examples of supported audit events, exclusively for visual QA. */
export function createPreviewHistory(order: OrderListItem): OrderHistoryEntry[] {
  const actors: Record<OrderHistoryActorRole, string> = {
    dispatcher: 'Іван Петренко', logist: 'Олена Кравченко',
    driver: 'Сергій Коваленко', admin: 'Адміністратор', system: 'Система',
  };
  const entries: OrderHistoryEntry[] = [];
  const add = (role: OrderHistoryActorRole, type: OrderHistoryEventType, changes: OrderHistoryChange[]) => {
    const version = entries.length + 1;
    entries.push({
      id: `${order.id}-preview-history-${version}`, orderId: order.id,
      actor: { id: `preview-${role}`, role, name: actors[role] },
      changes, type, summary: 'Демонстраційний приклад події',
      occurredAt: new Date(Date.parse(order.createdAt) + (version - 1) * 5 * 60_000).toISOString(),
      statusAtChange: order.status,
      versionBefore: version === 1 ? null : version - 1, versionAfter: version, version,
    });
  };
  add('dispatcher', 'created', []);
  add('dispatcher', 'updated', [{ field: 'dispatcherComment', before: null, after: 'Зателефонувати за 10 хвилин до прибуття.' }]);
  add('dispatcher', 'updated', [
    { field: 'customerName', before: 'Катерина', after: 'Катерина Олійник' },
    { field: 'customerPhone', before: '+380671112233', after: '+380671234567' },
  ]);
  add('dispatcher', 'updated', [
    { field: 'pickupAddress', before: 'вул. Садова, 38', after: order.pickupAddress },
    { field: 'destinationAddress', before: 'Лісове кладовище', after: order.destinationAddress },
  ]);
  add('dispatcher', 'updated', [{ field: 'scheduledAt', before: new Date(Date.parse(order.scheduledAt) - 3_600_000).toISOString(), after: order.scheduledAt }]);
  add('dispatcher', 'updated', [{ field: 'scheduledAt', before: new Date(Date.parse(order.scheduledAt) - 86_400_000).toISOString(), after: order.scheduledAt }]);
  add('dispatcher', 'updated', [
    { field: 'priority', before: 'planned', after: 'urgent' },
    { field: 'serviceClass', before: 'standard', after: 'vip' },
    { field: 'operationType', before: 'home_carry_out', after: 'mortuary_pickup' },
    { field: 'deceasedWeightKg', before: null, after: 85 },
    { field: 'clientPriceMinor', before: 1000000, after: 1250000 },
  ]);
  add('logist', 'updated', [
    { field: 'assignedVehicle', before: null, after: 'preview-board-01', afterDisplay: 'Борт 01', afterSecondaryDisplay: 'AA 1020 ВК · Mercedes-Benz Sprinter' },
    { field: 'assignmentStatus', before: null, after: 'scheduled' },
  ]);
  add('logist', 'updated', [
    { field: 'plannedExecutorPaymentMinor', before: 650000, after: 750000 },
    { field: 'companyRemainderMinor', before: 600000, after: 500000 },
  ]);
  for (const status of ['pending_driver', 'confirmed', 'timed_out', 'superseded', 'completed', 'cancelled']) {
    add('logist', 'updated', [{ field: 'assignmentStatus', before: 'scheduled', after: status }]);
  }
  add('logist', 'updated', [{
    field: 'vehicleId', before: 'preview-board-01', after: order.assignedVehicle?.id ?? 'preview-board-04',
    beforeDisplay: 'Борт 01', beforeSecondaryDisplay: 'AA 1020 ВК · Mercedes-Benz Sprinter',
    afterDisplay: order.assignedVehicle?.boardNumber ?? 'Борт 04',
    afterSecondaryDisplay: order.assignedVehicle?.plateNumber ?? 'AA 4404 КХ',
  }]);
  for (const stage of ['pending_driver', 'assigned', 'departed_to_pickup', 'arrived_pickup', 'departed_to_destination', 'completed', 'rejected', 'reassignment']) {
    add('driver', 'trip_stage_changed', [{ field: 'tripStage', before: 'not_started', after: stage }]);
  }
  for (const reason of ['pickup_soon', 'pickup_overdue', 'driver_rejected', 'driver_confirmation_timeout', 'resource_unavailable', 'assignment_conflict', 'order_changed', 'manual_attention']) {
    add('system', 'updated', [{ field: 'attentionReason', before: null, after: reason }]);
  }
  for (const status of ['waiting_logist', 'assigned', 'in_progress', 'completed', 'cancelled']) {
    add('system', 'status_changed', [{ field: 'status', before: 'created', after: status }]);
  }
  add('admin', 'updated', [{ field: 'customerPhone', before: '+380671112233', after: '+380671234567' }]);
  add('driver', 'updated', [{ field: 'attentionReason', before: null, after: 'resource_unavailable' }]);
  add('dispatcher', 'updated', [{ field: 'dispatcherComment', before: 'Під’їзд із вулиці.', after: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.' }]);
  const start = Date.parse(order.createdAt);
  const end = Math.max(start, Date.now());
  entries.forEach((entry, index) => {
    entry.occurredAt = new Date(start + (end - start) * index / (entries.length - 1)).toISOString();
  });
  return entries.reverse();
}
