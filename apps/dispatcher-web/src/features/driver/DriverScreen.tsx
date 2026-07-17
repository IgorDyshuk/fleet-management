import {
  demoNow,
  operationLabels,
  orderStatusLabels,
  sizeLabels,
} from "../../config/fleet";
import { getStatusPillClass, isActiveOrder, isConfirmedDriverOrder } from "../../lib/fleet";
import { formatDuration, orderSlot, sortByStart, toMinutes } from "../../lib/time";
import type { Driver, Order, OrderStatus, Vehicle } from "../../types/fleet";
import { DriverActionButton } from "./DriverActionButton";
import { RoutePoint } from "./RoutePoint";

type DriverScreenProps = {
  activeVehicle?: Vehicle;
  currentDriver: Driver;
  orders: Order[];
  onStatusChange: (orderId: string, status: OrderStatus) => void;
  onAcceptUrgentOrder: (orderId: string) => void;
  onRejectUrgentOrder: (orderId: string) => void;
  onBreakdown: (vehicleId: number) => void;
  onOpenShift: () => void;
};

export function DriverScreen({
  activeVehicle,
  currentDriver,
  orders,
  onStatusChange,
  onAcceptUrgentOrder,
  onRejectUrgentOrder,
  onBreakdown,
  onOpenShift,
}: DriverScreenProps) {
  const driverOrders = activeVehicle
    ? orders.filter((order) => order.vehicleId === activeVehicle.id && isConfirmedDriverOrder(order)).sort(sortByStart)
    : [];
  const pendingUrgentOrder = activeVehicle
    ? orders
        .filter(
          (order) =>
            order.vehicleId === activeVehicle.id &&
            order.priority === "urgent" &&
            order.status === "pending_driver" &&
            isActiveOrder(order),
        )
        .sort(sortByStart)[0]
    : undefined;
  const activeOrder = driverOrders[0];
  const futureOrders = driverOrders.slice(1);
  const navigationTarget = activeOrder?.status === "arrived" ? activeOrder.dropoff : activeOrder?.pickup;
  const navigationLabel = activeOrder?.status === "arrived" ? "Відкрити доставку в навігаторі" : "Відкрити подачу в навігаторі";

  if (!activeVehicle) {
    return (
      <section className="mx-auto h-[900px] max-h-[calc(100vh-3rem)] min-h-[720px] max-w-md rounded-[2rem] border-8 border-slate-900 bg-white p-5 shadow-2xl">
        <div className="rounded-2xl bg-slate-950 px-5 py-8 text-white">
          <p className="text-sm font-semibold text-slate-300">{currentDriver.name}</p>
          <h2 className="mt-2 text-2xl font-semibold">Борт не прийнято</h2>
          <p className="mt-3 text-sm text-slate-300">
            Щоб отримувати рейси, водій має прийняти автомобіль на зміну.
          </p>
          <button
            type="button"
            onClick={onOpenShift}
            className="mt-6 w-full rounded-lg bg-white px-4 py-3 text-sm font-semibold text-slate-950"
          >
            Перейти до вибору борта
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto h-[900px] max-h-[calc(100vh-3rem)] min-h-[720px] max-w-md rounded-[2rem] border-8 border-slate-900 bg-slate-950 p-2 shadow-2xl">
      <div className="flex h-full flex-col overflow-hidden rounded-[1.5rem] bg-slate-100">
        <div className="shrink-0 bg-slate-950 px-5 pb-5 pt-6 text-white">
          <p className="text-sm font-semibold text-slate-300">{currentDriver.name}</p>
          <div className="mt-2 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl font-semibold">Борт №{activeVehicle.id}</h2>
              <p className="mt-1 text-sm text-slate-300">{activeVehicle.model}</p>
            </div>
            <span className="rounded-full bg-emerald-400 px-3 py-1 text-xs font-semibold text-emerald-950">
              У зміні
            </span>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {pendingUrgentOrder ? (
            <UrgentOrderNotification
              order={pendingUrgentOrder}
              onAcceptUrgentOrder={onAcceptUrgentOrder}
              onRejectUrgentOrder={onRejectUrgentOrder}
            />
          ) : null}

          {activeOrder ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <span className={getStatusPillClass(activeOrder.status)}>
                  {orderStatusLabels[activeOrder.status]}
                </span>
                <span className="text-sm font-semibold text-slate-500">{activeOrder.id}</span>
              </div>
              <h3 className="mt-4 text-2xl font-semibold text-slate-950">
                {operationLabels[activeOrder.operation]}
              </h3>
              <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
                Подача до {activeOrder.startTime}. Залишок до дедлайну:{" "}
                {formatDuration(Math.max(0, toMinutes(activeOrder.startTime) - toMinutes(demoNow)))}
              </p>

              <div className="mt-4 space-y-3">
                <RoutePoint label="A" title="Адреса подачі" value={activeOrder.pickup} />
                <RoutePoint label="B" title="Адреса доставки" value={activeOrder.dropoff} />
              </div>

              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(navigationTarget ?? activeOrder.pickup)}`}
                target="_blank"
                rel="noreferrer"
                className="mt-4 flex w-full items-center justify-center rounded-lg border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-800"
              >
                {navigationLabel}
              </a>

              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase text-slate-400">Клієнт</p>
                <p className="mt-1 text-base font-semibold text-slate-950">{activeOrder.clientName}</p>
                <a
                  href={`tel:${activeOrder.phone}`}
                  className="mt-3 flex w-full items-center justify-center rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white"
                >
                  Подзвонити клієнту
                </a>
              </div>

              <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3">
                <p className="text-xs font-semibold uppercase text-blue-500">Деталі бланка</p>
                <p className="mt-2 text-sm font-semibold text-blue-950">Габарит: {sizeLabels[activeOrder.size]}</p>
                <p className="mt-1 text-sm text-blue-900">{activeOrder.comment}</p>
              </div>

              <DriverActionButton order={activeOrder} onStatusChange={onStatusChange} />
              <button
                type="button"
                onClick={() => onBreakdown(activeVehicle.id)}
                className="mt-3 w-full rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
              >
                Повідомити про поломку / зняти з рейсу
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm">
              <h3 className="text-xl font-semibold text-slate-950">Активного рейсу немає</h3>
              <p className="mt-2 text-sm text-slate-600">
                Нове призначення з'явиться тут одразу після рішення логіста.
              </p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="text-base font-semibold text-slate-950">Мій план на сьогодні</h3>
            <div className="mt-3 space-y-2">
              {futureOrders.length ? (
                futureOrders.map((order) => (
                  <div key={order.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">
                      {orderSlot(order)} | {operationLabels[order.operation]}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">{order.pickup}</p>
                  </div>
                ))
              ) : (
                <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-500">
                  Майбутніх рейсів для цього борта немає.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

type UrgentOrderNotificationProps = {
  order: Order;
  onAcceptUrgentOrder: (orderId: string) => void;
  onRejectUrgentOrder: (orderId: string) => void;
};

function UrgentOrderNotification({
  order,
  onAcceptUrgentOrder,
  onRejectUrgentOrder,
}: UrgentOrderNotificationProps) {
  return (
    <div className="urgent-notification rounded-xl border-2 border-red-300 bg-white p-4 shadow-xl shadow-red-950/10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-red-600">Новий терміновий рейс</p>
          <h3 className="mt-1 text-xl font-semibold text-slate-950">{operationLabels[order.operation]}</h3>
        </div>
        <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">{order.id}</span>
      </div>

      <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
        Подача до {order.startTime}. Потрібне підтвердження водія.
      </p>

      <div className="mt-4 space-y-3">
        <RoutePoint label="A" title="Адреса подачі" value={order.pickup} />
        <RoutePoint label="B" title="Адреса доставки" value={order.dropoff} />
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="text-xs font-semibold uppercase text-slate-400">Клієнт</p>
        <p className="mt-1 text-sm font-semibold text-slate-950">
          {order.clientName} | {order.phone}
        </p>
        <p className="mt-2 text-sm text-slate-600">{order.comment}</p>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onRejectUrgentOrder(order.id)}
          className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700"
        >
          Відмовитись
        </button>
        <button
          type="button"
          onClick={() => onAcceptUrgentOrder(order.id)}
          className="rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-red-700"
        >
          Прийняти
        </button>
      </div>
    </div>
  );
}
