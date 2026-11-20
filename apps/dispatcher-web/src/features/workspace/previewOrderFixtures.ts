import { mockOrderFixtures } from '../../../../fleet-mobile/src/services/orders/mockOrderFixtures.ts';
import type { OrderListItem } from './domain';

/** Extra browser-only examples; never alter the mobile/shared mock scenario. */
export function createPreviewOrderFixtures(): OrderListItem[] {
  const counts = new Map<string, number>();
  const orders = structuredClone(mockOrderFixtures.filter((order) => {
    const status = order.status === 'created' ? 'waiting_logist' : order.status;
    const count = counts.get(status) ?? 0;
    if (count >= 3) return false;
    counts.set(status, count + 1);
    return true;
  }));
  const examples = [
    { customer: 'Олена Демченко', pickup: 'вул. Саксаганського, 31', destination: 'Зал прощання, вул. Райдужна, 5' },
    { customer: 'Андрій Мельник', pickup: 'просп. Голосіївський, 84', destination: 'Байкове кладовище, центральний вхід' },
    { customer: 'Марія Ковальчук', pickup: 'вул. Кирилівська, 24', destination: 'Міський морг, вул. Оранжерейна, 3' },
    { customer: 'Сергій Бондар', pickup: 'вул. Антоновича, 56, кв. 12', destination: 'Лісове кладовище, центральна алея' },
  ];
  const statuses = ['waiting_logist', 'assigned', 'in_progress', 'completed', 'cancelled'] as const;
  const execution = mockOrderFixtures.find((order) => order.activeVehicleShift && order.assignedVehicle);
  let number = 2000;
  for (const status of statuses) {
    const existing = orders.filter((order) => status === 'waiting_logist'
      ? order.status === 'waiting_logist' || order.status === 'created'
      : order.status === status);
    const source = existing[0];
    if (!source) continue;
    for (let index = existing.length; index < 3; index += 1) {
      const example = examples[(index - existing.length) % examples.length];
      const id = `web-preview-${status}-${index}`;
      const scheduled = new Date();
      scheduled.setDate(scheduled.getDate() + (status === 'completed' || status === 'cancelled' ? -index : 1));
      scheduled.setHours(9 + index, index % 2 ? 30 : 0, 0, 0);
      if (status === 'in_progress') scheduled.setTime(Date.now() - (30 + index * 5) * 60_000);
      const scheduledAt = scheduled.toISOString();
      const scheduledEndAt = new Date(scheduled.getTime() + 90 * 60_000).toISOString();
      const order: OrderListItem = {
        ...structuredClone(source),
        id,
        orderNumber: `PF-2026-${String(++number).padStart(5, '0')}`,
        customerName: example.customer,
        pickupAddress: example.pickup,
        destinationAddress: example.destination,
        priority: index % 2 ? 'planned' : 'urgent',
        serviceClass: index % 2 ? 'standard' : 'vip',
        operationType: index % 2 ? 'home_carry_out' : 'cemetery_procession',
        scheduledAt,
        scheduledEndAt,
        createdAt: new Date(scheduled.getTime() - 86_400_000).toISOString(),
        updatedAt: scheduledAt,
        attentionReasons: [],
        version: 1,
      };
      if (order.assignment) {
        order.assignment = { ...order.assignment, id: `${id}-assignment`, orderId: id };
      }
      if (status === 'assigned' && order.priority === 'planned' && order.assignment) {
        order.assignment.status = 'scheduled';
        order.assignment.confirmationExpiresAt = null;
        order.tripStage = 'not_started';
      }
      if (status === 'completed' && execution?.assignedVehicle && execution.activeVehicleShift) {
        order.completion = {
          completedAt: scheduledEndAt,
          driver: { ...execution.activeVehicleShift.driver },
          vehicle: { ...execution.assignedVehicle },
          shiftId: `${id}-completed-shift`,
        };
        order.assignedVehicle = { ...execution.assignedVehicle };
        order.activeVehicleShift = null;
        order.tripStage = 'completed';
        if (order.assignment) {
          order.assignment.vehicleId = execution.assignedVehicle.id;
          order.assignment.status = 'completed';
        }
      }
      orders.push(order);
    }
  }
  return orders;
}
