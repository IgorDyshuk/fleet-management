import { operationLabels, orderStatusLabels, priorityLabels } from "../../config/fleet";
import { cx } from "../../lib/classNames";
import { getStatusPillClass } from "../../lib/fleet";
import type { Order } from "../../types/fleet";

type QueueGroupProps = {
  title: string;
  emptyText: string;
  orders: Order[];
  selectedOrderId?: string;
  onSelectOrder: (orderId: string) => void;
};

export function QueueGroup({
  title,
  emptyText,
  orders,
  selectedOrderId,
  onSelectOrder,
}: QueueGroupProps) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        <span className="text-xs font-semibold text-slate-400">{orders.length}</span>
      </div>
      <div className="space-y-3">
        {orders.length ? (
          orders.map((order) => (
            <button
              key={order.id}
              type="button"
              onClick={() => onSelectOrder(order.id)}
              className={cx(
                "w-full rounded-lg border p-4 text-left transition",
                order.status === "reassignment"
                  ? "border-red-300 bg-red-50"
                  : order.priority === "urgent"
                    ? "border-red-200 bg-white"
                    : "border-slate-200 bg-white",
                selectedOrderId === order.id && "ring-2 ring-slate-950",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className={getStatusPillClass(order.status)}>{orderStatusLabels[order.status]}</span>
                <span className={getStatusPillClass(order.priority)}>{priorityLabels[order.priority]}</span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-slate-950">{order.id}</p>
                <p className="text-sm font-semibold text-slate-700">{order.startTime}</p>
              </div>
              <p className="mt-1 text-sm font-medium text-slate-800">{operationLabels[order.operation]}</p>
              <p className="mt-2 line-clamp-2 text-sm text-slate-600">{order.pickup}</p>
              {order.reassignmentReason ? (
                <p className="mt-3 rounded-md bg-red-100 px-2 py-1 text-xs font-semibold text-red-700">
                  {order.reassignmentReason}
                </p>
              ) : null}
              {order.status === "pending_driver" ? (
                <p className="mt-3 rounded-md bg-violet-100 px-2 py-1 text-xs font-semibold text-violet-700">
                  Відправлено водію. Очікуємо підтвердження.
                </p>
              ) : null}
            </button>
          ))
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-500">
            {emptyText}
          </div>
        )}
      </div>
    </div>
  );
}
