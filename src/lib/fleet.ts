import { demoNow, vehicleStatusLabels } from "../config/fleet";
import type { Driver, Order, OrderStatus, Priority, Vehicle, VehicleStatus } from "../types/fleet";
import { cx } from "./classNames";
import { formatDuration, toMinutes } from "./time";

export function isQueueOrder(order: Order) {
  return order.status === "queue" || order.status === "reassignment";
}

export function isActiveOrder(order: Order) {
  return (
    order.status === "pending_driver" ||
    order.status === "assigned" ||
    order.status === "departed" ||
    order.status === "arrived"
  );
}

export function isConfirmedDriverOrder(order: Order) {
  return order.status === "assigned" || order.status === "departed" || order.status === "arrived";
}

export function getDriverName(drivers: Driver[], driverId?: string) {
  if (!driverId) return "Водій не прив'язаний";
  return drivers.find((driver) => driver.id === driverId)?.name ?? "Невідомий водій";
}

export function getVehicleDisplayStatus(vehicle: Vehicle, orders: Order[]) {
  if (vehicle.status !== "free" && vehicle.status !== "busy") {
    return vehicleStatusLabels[vehicle.status];
  }

  const vehicleOrders = orders.filter((order) => order.vehicleId === vehicle.id && isActiveOrder(order));
  const activeOnLine = vehicleOrders.find((order) => order.status === "departed" || order.status === "arrived");
  if (activeOnLine) return "У рейсі";

  const pendingOrder = vehicleOrders.find((order) => order.status === "pending_driver");
  if (pendingOrder) return "Очікує водія";

  const nextOrder = vehicleOrders
    .filter((order) => toMinutes(order.startTime) > toMinutes(demoNow))
    .sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime))[0];

  if (nextOrder) {
    const windowMinutes = Math.max(0, toMinutes(nextOrder.startTime) - toMinutes(demoNow));
    return `Умовно вільний, вікно ${formatDuration(windowMinutes)}`;
  }

  const waitingOrder = vehicleOrders.find((order) => order.status === "assigned");
  if (waitingOrder) return "Очікує виїзду";

  return "Вільний";
}

export function getStatusPillClass(status: VehicleStatus | OrderStatus | Priority) {
  const base = "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold";
  const palette: Record<string, string> = {
    urgent: "border-red-200 bg-red-50 text-red-700",
    planned: "border-sky-200 bg-sky-50 text-sky-700",
    queue: "border-slate-200 bg-slate-50 text-slate-600",
    reassignment: "border-red-300 bg-red-100 text-red-800",
    pending_driver: "border-violet-200 bg-violet-50 text-violet-700",
    assigned: "border-blue-200 bg-blue-50 text-blue-700",
    departed: "border-amber-200 bg-amber-50 text-amber-800",
    arrived: "border-purple-200 bg-purple-50 text-purple-700",
    completed: "border-emerald-200 bg-emerald-50 text-emerald-700",
    free: "border-emerald-200 bg-emerald-50 text-emerald-700",
    busy: "border-amber-200 bg-amber-50 text-amber-800",
    sanitation: "border-cyan-200 bg-cyan-50 text-cyan-800",
    offline: "border-slate-200 bg-slate-100 text-slate-600",
    repair: "border-red-300 bg-red-100 text-red-800",
  };

  return cx(base, palette[status]);
}

export function getVehicleStatusPillClass(vehicle: Vehicle, orders: Order[]) {
  const displayStatus = getVehicleDisplayStatus(vehicle, orders);
  const base = "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold";

  if (displayStatus === "Вільний") {
    return cx(base, "border-emerald-200 bg-emerald-50 text-emerald-700");
  }

  if (displayStatus.startsWith("Умовно вільний")) {
    return cx(base, "border-lime-200 bg-lime-50 text-lime-800");
  }

  if (displayStatus === "У рейсі") {
    return cx(base, "border-amber-200 bg-amber-50 text-amber-800");
  }

  if (displayStatus === "Очікує виїзду" || displayStatus === "Очікує водія") {
    return cx(base, "border-blue-200 bg-blue-50 text-blue-700");
  }

  if (vehicle.status === "sanitation") {
    return cx(base, "border-cyan-200 bg-cyan-50 text-cyan-800");
  }

  if (vehicle.status === "offline") {
    return cx(base, "border-slate-200 bg-slate-100 text-slate-600");
  }

  return cx(base, "border-red-300 bg-red-100 text-red-800");
}

export function getAssignmentBlocker(order: Order, vehicle: Vehicle, orders: Order[], endTime: string) {
  if (vehicle.status === "repair") return "Борт на ремонті";
  if (vehicle.status === "offline") return "Борт не в зміні";
  if (vehicle.status === "sanitation") return "Борт на санітарній обробці";
  if (order.priority === "urgent" && !vehicle.driverId) return "Водій не прийняв борт";

  const proposedStart = toMinutes(order.startTime);
  const proposedEnd = toMinutes(endTime);
  const overlappingOrder = orders
    .filter((candidate) => candidate.vehicleId === vehicle.id && candidate.id !== order.id && isActiveOrder(candidate))
    .find((candidate) => proposedStart < toMinutes(candidate.endTime) && proposedEnd > toMinutes(candidate.startTime));

  if (overlappingOrder) {
    return `Не встигає до рейсу ${overlappingOrder.id} о ${overlappingOrder.startTime}`;
  }

  return "";
}
