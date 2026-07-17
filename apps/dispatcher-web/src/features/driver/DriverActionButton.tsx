import { orderStatusLabels } from "../../config/fleet";
import type { Order, OrderStatus } from "../../types/fleet";

type DriverActionButtonProps = {
  order: Order;
  onStatusChange: (orderId: string, status: OrderStatus) => void;
};

export function DriverActionButton({ order, onStatusChange }: DriverActionButtonProps) {
  const nextAction: Record<"assigned" | "departed" | "arrived", { label: string; status: OrderStatus }> = {
    assigned: { label: "ВИЇХАВ НА ТОЧКУ", status: "departed" },
    departed: { label: "НА МІСЦІ", status: "arrived" },
    arrived: { label: "ЗАВЕРШИВ РЕЙС", status: "completed" },
  };

  if (
    order.status === "completed" ||
    order.status === "queue" ||
    order.status === "reassignment" ||
    order.status === "pending_driver"
  ) {
    return null;
  }

  const action = nextAction[order.status];

  return (
    <button
      type="button"
      onClick={() => onStatusChange(order.id, action.status)}
      className="mt-5 w-full rounded-lg bg-slate-950 px-4 py-4 text-base font-semibold text-white shadow-sm"
      aria-label={`${orderStatusLabels[action.status]} рейс ${order.id}`}
    >
      {action.label}
    </button>
  );
}
