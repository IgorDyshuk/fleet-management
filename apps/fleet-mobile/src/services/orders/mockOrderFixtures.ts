import type { OrderListItem } from './ordersModel.ts';

const dateAt = (daysFromNow: number, hour: number, minute: number) => {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};

export const mockOrderFixtures: readonly OrderListItem[] = [
  {
    createdAt: dateAt(-0, 9, 18),
    customerName: 'Ірина Бондаренко',
    destinationAddress: 'Київський крематорій, вул. Байкова, 16',
    id: 'mock-order-1248',
    operationType: 'mortuary_pickup',
    orderNumber: 'PF-2026-01248',
    pickupAddress: 'вул. Велика Васильківська, 102',
    priority: 'urgent',
    scheduledAt: dateAt(0, 15, 20),
    serviceClass: 'vip',
    status: 'waiting_logist',
  },
  {
    createdAt: dateAt(-1, 16, 4),
    customerName: 'Марія Коваль',
    destinationAddress: 'Берковецьке кладовище, сектор 8',
    id: 'mock-order-1247',
    operationType: 'cemetery_procession',
    orderNumber: 'PF-2026-01247',
    pickupAddress: 'вул. Миколи Лєскова, 7',
    priority: 'planned',
    scheduledAt: dateAt(1, 10, 0),
    serviceClass: 'standard',
    status: 'assigned',
  },
  {
    createdAt: dateAt(-2, 13, 42),
    customerName: 'Олександр Мельник',
    destinationAddress: 'Південне кладовище, центральний в’їзд',
    id: 'mock-order-1246',
    operationType: 'home_carry_out',
    orderNumber: 'PF-2026-01246',
    pickupAddress: 'вул. Садова, 38, кв. 14',
    priority: 'urgent',
    scheduledAt: dateAt(0, 13, 55),
    serviceClass: 'standard',
    status: 'in_progress',
  },
  {
    createdAt: dateAt(-3, 11, 12),
    customerName: 'Наталія Шевченко',
    destinationAddress: 'Крематорій, вул. Байкова, 16',
    id: 'mock-order-1245',
    operationType: 'cremation_transit',
    orderNumber: 'PF-2026-01245',
    pickupAddress: 'вул. Антоновича, 21',
    priority: 'planned',
    scheduledAt: dateAt(-1, 14, 30),
    serviceClass: 'vip',
    status: 'completed',
  },
  {
    createdAt: dateAt(-4, 8, 46),
    customerName: 'Вікторія Ткаченко',
    destinationAddress: 'Лісове кладовище, сектор 3',
    id: 'mock-order-1244',
    operationType: 'cemetery_procession',
    orderNumber: 'PF-2026-01244',
    pickupAddress: 'вул. Героїв Дніпра, 42',
    priority: 'planned',
    scheduledAt: dateAt(-2, 11, 0),
    serviceClass: 'standard',
    status: 'cancelled',
  },
  {
    createdAt: dateAt(-5, 15, 9),
    customerName: 'Сергій Романюк',
    destinationAddress: 'Міський морг, вул. Оранжерейна, 3',
    id: 'mock-order-1243',
    operationType: 'mortuary_pickup',
    orderNumber: 'PF-2026-01243',
    pickupAddress: 'вул. Липська, 18',
    priority: 'planned',
    scheduledAt: dateAt(2, 9, 30),
    serviceClass: 'standard',
    status: 'created',
  },
];
