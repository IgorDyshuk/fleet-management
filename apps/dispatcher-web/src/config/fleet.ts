import type {
  BodySize,
  OperationType,
  OrderStatus,
  Priority,
  Role,
  VehicleStatus,
} from "../types/fleet";

export const demoDate = "2026-06-29";
export const demoNow = "08:45";

export const operationLabels: Record<OperationType, string> = {
  morgue_pickup: "Забір у морг",
  home_carryout: "Винос з дому",
  cemetery_procession: "Процесія на кладовище",
  cremation_transit: "Транзит на кремацію",
};

export const operationDurations: Record<OperationType, number> = {
  morgue_pickup: 90,
  home_carryout: 210,
  cemetery_procession: 210,
  cremation_transit: 120,
};

export const priorityLabels: Record<Priority, string> = {
  urgent: "Терміново",
  planned: "Планово",
};

export const sizeLabels: Record<BodySize, string> = {
  standard: "Стандарт",
  xl: "XL",
};

export const orderStatusLabels: Record<OrderStatus, string> = {
  queue: "У черзі",
  reassignment: "Аварійний перенос",
  pending_driver: "Очікує водія",
  assigned: "Призначено",
  departed: "Виїхав",
  arrived: "На місці",
  completed: "Завершено",
};

export const vehicleStatusLabels: Record<VehicleStatus, string> = {
  free: "Вільний",
  busy: "У рейсі",
  sanitation: "Санітарна обробка",
  offline: "Офлайн / не в зміні",
  repair: "На ремонті",
};

export const roleTabs: Array<{ id: Role; label: string; description: string }> = [
  { id: "dispatcher", label: "Диспетчер", description: "створення бланка" },
  { id: "logist", label: "Логіст", description: "призначення рейсу" },
  { id: "driver", label: "Водій", description: "мобільний екран" },
  { id: "shift", label: "Зміна водія", description: "прийняти борт" },
];
