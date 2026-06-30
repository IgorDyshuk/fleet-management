import { InfoTile } from "../../components/common/InfoTile";
import {
  demoNow,
  operationDurations,
  operationLabels,
  orderStatusLabels,
  priorityLabels,
  sizeLabels,
} from "../../config/fleet";
import { getAssignmentBlocker, getStatusPillClass, getVehicleDisplayStatus } from "../../lib/fleet";
import { formatDate, formatDuration } from "../../lib/time";
import type { Driver, Order, Vehicle } from "../../types/fleet";
import { QueueGroup } from "./QueueGroup";
import { VehicleCard } from "./VehicleCard";

type LogistScreenProps = {
  orders: Order[];
  vehicles: Vehicle[];
  drivers: Driver[];
  queueOrders: Order[];
  selectedOrder?: Order;
  selectedVehicle?: Vehicle;
  slotEnd: string;
  onSelectOrder: (orderId: string) => void;
  onSelectVehicle: (vehicleId: number) => void;
  onSlotEndChange: (time: string) => void;
  onAssign: () => void;
  onAdminDetach: (vehicleId: number) => void;
  onBreakdown: (vehicleId: number) => void;
};

export function LogistScreen({
  orders,
  vehicles,
  drivers,
  queueOrders,
  selectedOrder,
  selectedVehicle,
  slotEnd,
  onSelectOrder,
  onSelectVehicle,
  onSlotEndChange,
  onAssign,
  onAdminDetach,
  onBreakdown,
}: LogistScreenProps) {
  const urgentOrders = queueOrders.filter((order) => order.priority === "urgent" || order.status === "reassignment");
  const plannedOrders = queueOrders.filter((order) => order.priority === "planned" && order.status !== "reassignment");
  const selectedBlocker =
    selectedOrder && selectedVehicle ? getAssignmentBlocker(selectedOrder, selectedVehicle, orders, slotEnd) : "";
  const sortedVehicles = [...vehicles].sort((first, second) => {
    const firstRank = getVehicleSortRank(first, selectedOrder, orders, slotEnd);
    const secondRank = getVehicleSortRank(second, selectedOrder, orders, slotEnd);

    if (firstRank !== secondRank) return firstRank - secondRank;
    return first.id - second.id;
  });

  return (
    <section className="grid gap-6 xl:grid-cols-[minmax(22rem,0.78fr)_minmax(36rem,1.22fr)]">
      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-5">
          <p className="text-sm font-semibold text-slate-500">Ліва колонка</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-950">Черга бланків</h2>
        </div>
        <div className="space-y-5 p-4">
          <QueueGroup
            title="Термінові та аварійні"
            emptyText="Термінових бланків немає"
            orders={urgentOrders}
            selectedOrderId={selectedOrder?.id}
            onSelectOrder={onSelectOrder}
          />
          <QueueGroup
            title="Планові"
            emptyText="Планових бланків немає"
            orders={plannedOrders}
            selectedOrderId={selectedOrder?.id}
            onSelectOrder={onSelectOrder}
          />
        </div>
      </div>

      <div className="space-y-6">
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-500">Рішення логіста</p>
              <h2 className="mt-1 text-2xl font-semibold text-slate-950">Тайм-боксинг і призначення</h2>
            </div>
            {selectedOrder ? (
              <span className={getStatusPillClass(selectedOrder.priority)}>
                {priorityLabels[selectedOrder.priority]}
              </span>
            ) : null}
          </div>

          {selectedOrder ? (
            <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={getStatusPillClass(selectedOrder.status)}>
                    {orderStatusLabels[selectedOrder.status]}
                  </span>
                  <span className="text-sm font-semibold text-slate-700">{selectedOrder.id}</span>
                  <span className="text-sm text-slate-500">{formatDate(selectedOrder.date)}</span>
                </div>
                <h3 className="mt-3 text-lg font-semibold text-slate-950">
                  {operationLabels[selectedOrder.operation]}
                </h3>
                <p className="mt-2 text-sm text-slate-600">
                  {selectedOrder.pickup} {"->"} {selectedOrder.dropoff}
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <InfoTile label="Старт" value={selectedOrder.startTime} />
                  <InfoTile
                    label="Норматив"
                    value={formatDuration(operationDurations[selectedOrder.operation])}
                  />
                  <InfoTile label="Габарит" value={sizeLabels[selectedOrder.size]} />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">Кінець слота</span>
                  <input
                    type="time"
                    value={slotEnd}
                    onChange={(event) => onSlotEndChange(event.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </label>
                <p className="mt-3 text-sm text-slate-600">
                  Запропонований слот: {selectedOrder.startTime} - {slotEnd}
                </p>
                {selectedVehicle ? (
                  <p className="mt-3 text-sm font-medium text-slate-700">
                    Обрано Борт №{selectedVehicle.id}: {selectedVehicle.model}
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">Оберіть вільний борт у панелі автопарку.</p>
                )}
                {selectedBlocker ? (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
                    {selectedBlocker}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={onAssign}
                  disabled={!selectedVehicle || Boolean(selectedBlocker)}
                  className="mt-4 w-full rounded-lg bg-slate-950 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  Призначити рейс
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">
              Оберіть бланк у черзі, щоб побачити розрахований слот і доступні борти.
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-500">Права колонка</p>
              <h2 className="mt-1 text-2xl font-semibold text-slate-950">Панель автопарку</h2>
            </div>
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-600">
              Поточний час демо: {demoNow}
            </p>
          </div>
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            {sortedVehicles.map((vehicle) => (
              <VehicleCard
                key={vehicle.id}
                vehicle={vehicle}
                orders={orders}
                drivers={drivers}
                selected={selectedVehicle?.id === vehicle.id}
                selectedOrder={selectedOrder}
                slotEnd={slotEnd}
                onSelectVehicle={onSelectVehicle}
                onAdminDetach={onAdminDetach}
                onBreakdown={onBreakdown}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function getVehicleSortRank(vehicle: Vehicle, selectedOrder: Order | undefined, orders: Order[], slotEnd: string) {
  const blocker = selectedOrder ? getAssignmentBlocker(selectedOrder, vehicle, orders, slotEnd) : "";
  const displayStatus = getVehicleDisplayStatus(vehicle, orders);

  if (!blocker && displayStatus === "Вільний") return 0;
  if (!blocker && displayStatus.startsWith("Умовно вільний")) return 1;
  if (!blocker && displayStatus === "У рейсі") return 2;
  if (!blocker && displayStatus === "Очікує виїзду") return 3;
  if (!blocker && displayStatus === "Очікує водія") return 4;

  const rankByStatus: Record<Vehicle["status"], number> = {
    free: 5,
    busy: 6,
    sanitation: 7,
    offline: 8,
    repair: 9,
  };

  return rankByStatus[vehicle.status];
}
