import { InfoTile } from "../../components/common/InfoTile";
import { operationLabels, orderStatusLabels } from "../../config/fleet";
import { cx } from "../../lib/classNames";
import {
  getAssignmentBlocker,
  getDriverName,
  getStatusPillClass,
  getVehicleStatusPillClass,
  getVehicleDisplayStatus,
  isActiveOrder,
  isQueueOrder,
} from "../../lib/fleet";
import { orderSlot, sortByStart } from "../../lib/time";
import type { Driver, Order, Vehicle } from "../../types/fleet";

type VehicleCardProps = {
  vehicle: Vehicle;
  orders: Order[];
  drivers: Driver[];
  selected: boolean;
  selectedOrder?: Order;
  slotEnd: string;
  onSelectVehicle: (vehicleId: number) => void;
  onAdminDetach: (vehicleId: number) => void;
  onBreakdown: (vehicleId: number) => void;
};

export function VehicleCard({
  vehicle,
  orders,
  drivers,
  selected,
  selectedOrder,
  slotEnd,
  onSelectVehicle,
  onAdminDetach,
  onBreakdown,
}: VehicleCardProps) {
  const vehicleOrders = orders.filter((order) => order.vehicleId === vehicle.id && isActiveOrder(order)).sort(sortByStart);
  const nextOrder = vehicleOrders[0];
  const pendingDriverOrder = vehicleOrders.find((order) => order.status === "pending_driver");
  const displayStatus = getVehicleDisplayStatus(vehicle, orders);
  const blocker =
    selectedOrder && isQueueOrder(selectedOrder)
      ? getAssignmentBlocker(selectedOrder, vehicle, orders, slotEnd)
      : "";

  return (
    <article
      className={cx(
        "rounded-lg border bg-white p-4 shadow-sm transition",
        selected ? "border-slate-950 ring-2 ring-slate-950" : "border-slate-200",
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase text-slate-400">Борт №{vehicle.id}</p>
          <h3 className="mt-1 text-lg font-semibold text-slate-950">{vehicle.model}</h3>
          <p className="mt-1 text-sm text-slate-500">{vehicle.plate}</p>
        </div>
        <span className={cx(getVehicleStatusPillClass(vehicle, orders), "max-w-48 justify-center text-center leading-tight")}>
          {displayStatus}
        </span>
      </div>

      <div className="mt-4">
        <InfoTile label="Водій" value={getDriverName(drivers, vehicle.driverId)} />
      </div>

      {nextOrder ? (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={getStatusPillClass(nextOrder.status)}>{orderStatusLabels[nextOrder.status]}</span>
            <span className="text-sm font-semibold text-slate-700">{nextOrder.id}</span>
          </div>
          <p className="mt-2 text-sm font-medium text-slate-800">
            {orderSlot(nextOrder)} | {operationLabels[nextOrder.operation]}
          </p>
          <p className="mt-1 text-sm text-slate-500">{nextOrder.pickup}</p>
          {pendingDriverOrder?.id === nextOrder.id ? (
            <p className="mt-3 rounded-md bg-violet-100 px-2 py-1 text-xs font-semibold text-violet-700">
              Срочний рейс відправлено водію. Очікуємо підтвердження або відмову.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {selectedOrder && !blocker ? (
          <button
            type="button"
            onClick={() => onSelectVehicle(vehicle.id)}
            className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:border-slate-500 sm:col-span-2"
          >
            Обрати для рейсу
          </button>
        ) : null}

        {selectedOrder && blocker ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 sm:col-span-2">
            Неможливо призначити: {blocker}
          </p>
        ) : null}

        {!selectedOrder ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-500 sm:col-span-2">
            Оберіть бланк у черзі, щоб призначити борт.
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => onAdminDetach(vehicle.id)}
          disabled={!vehicle.driverId}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold leading-tight text-slate-700 hover:border-slate-500 disabled:border-slate-200 disabled:text-slate-300"
        >
          {vehicle.driverId ? "Відв'язати водія" : "Водія не прив'язано"}
        </button>

        <button
          type="button"
          onClick={() => onBreakdown(vehicle.id)}
          disabled={vehicle.status === "repair"}
          className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold leading-tight text-red-700 hover:border-red-400 disabled:border-slate-200 disabled:text-slate-300"
        >
          Поломка борта
        </button>
      </div>
    </article>
  );
}
