import type { OrderAttentionReason } from '@/services/orders/ordersModel';

const stringDetail = (reason: OrderAttentionReason, key: string) => {
  const value = reason.details?.[key];
  return typeof value === 'string' ? value.trim() : '';
};

/**
 * A broken order no longer has `assignedVehicle`. The server therefore keeps
 * this safe, pre-breakdown vehicle snapshot on `resource_unavailable`.
 */
export const getBreakdownVehicleSnapshotLabel = (reason: OrderAttentionReason) => {
  const boardNumber = stringDetail(reason, 'vehicleBoardNumber');
  const plateNumber = stringDetail(reason, 'vehiclePlateNumber');
  return [boardNumber, plateNumber].filter(Boolean).join(' · ');
};
