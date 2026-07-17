import { useState } from "react";
import { vehicleStatusLabels } from "../../config/fleet";
import { cx } from "../../lib/classNames";
import { getDriverName, getStatusPillClass } from "../../lib/fleet";
import type { Driver, DriverSession, Vehicle } from "../../types/fleet";

type ShiftScreenProps = {
  currentDriver: Driver;
  driverSession: DriverSession;
  vehicles: Vehicle[];
  drivers: Driver[];
  onAcceptVehicle: (vehicleId: number) => void;
  onReleaseVehicle: (vehicleId: number) => void;
};

export function ShiftScreen({
  currentDriver,
  driverSession,
  vehicles,
  drivers,
  onAcceptVehicle,
  onReleaseVehicle,
}: ShiftScreenProps) {
  const [isChoosingVehicle, setIsChoosingVehicle] = useState(false);
  const activeVehicle = vehicles.find((vehicle) => vehicle.id === driverSession.activeVehicleId);
  const lastVehicle = vehicles.find((vehicle) => vehicle.id === currentDriver.lastVehicleId);
  const sortedVehicles = [...vehicles].sort((first, second) => {
    const firstRank = getShiftVehicleRank(first, currentDriver, driverSession, lastVehicle?.id);
    const secondRank = getShiftVehicleRank(second, currentDriver, driverSession, lastVehicle?.id);

    if (firstRank !== secondRank) return firstRank - secondRank;
    return first.id - second.id;
  });

  function handleReleaseVehicle(vehicleId: number) {
    setIsChoosingVehicle(false);
    onReleaseVehicle(vehicleId);
  }

  function handleAcceptVehicle(vehicleId: number) {
    onAcceptVehicle(vehicleId);
  }

  return (
    <section className="mx-auto h-[900px] max-h-[calc(100vh-3rem)] min-h-[720px] max-w-md rounded-[2rem] border-8 border-slate-900 bg-slate-950 p-2 shadow-2xl">
      <div className="flex h-full flex-col overflow-hidden rounded-[1.5rem] bg-slate-100">
        <div className="shrink-0 bg-slate-950 px-5 pb-5 pt-6 text-white">
          <p className="text-sm font-semibold text-slate-300">Зміна водія</p>
          <div className="mt-2 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl font-semibold">{currentDriver.name}</h2>
              <p className="mt-1 text-sm text-slate-300">{currentDriver.phone}</p>
            </div>
            <span
              className={cx(
                "rounded-full px-3 py-1 text-xs font-semibold",
                activeVehicle ? "bg-emerald-400 text-emerald-950" : "bg-slate-700 text-slate-200",
              )}
            >
              {activeVehicle ? "У зміні" : "Без борта"}
            </span>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {activeVehicle ? (
            <ActiveVehiclePanel vehicle={activeVehicle} onReleaseVehicle={handleReleaseVehicle} />
          ) : isChoosingVehicle ? (
            <VehicleChoicePanel
              currentDriver={currentDriver}
              driverSession={driverSession}
              vehicles={sortedVehicles}
              drivers={drivers}
              onAcceptVehicle={handleAcceptVehicle}
              onBack={() => setIsChoosingVehicle(false)}
            />
          ) : (
            <FastCheckPanel
              lastVehicle={lastVehicle}
              onAcceptVehicle={handleAcceptVehicle}
              onChooseAnother={() => setIsChoosingVehicle(true)}
            />
          )}
        </div>
      </div>
    </section>
  );
}

type ActiveVehiclePanelProps = {
  vehicle: Vehicle;
  onReleaseVehicle: (vehicleId: number) => void;
};

function ActiveVehiclePanel({ vehicle, onReleaseVehicle }: ActiveVehiclePanelProps) {
  return (
    <div className="flex min-h-full flex-col rounded-xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
      <div>
        <p className="text-xs font-semibold uppercase text-emerald-700">Ваш поточний борт</p>
        <h3 className="mt-3 text-3xl font-semibold leading-tight text-emerald-950">Борт №{vehicle.id}</h3>
        <p className="mt-2 text-xl font-semibold text-emerald-950">{vehicle.model}</p>
        <p className="mt-1 text-base text-emerald-800">{vehicle.plate}</p>
      </div>

      <div className="mt-6 rounded-xl border border-emerald-200 bg-white/75 p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-emerald-950">Статус борта</span>
          <span className={getStatusPillClass(vehicle.status)}>{vehicleStatusLabels[vehicle.status]}</span>
        </div>
        <p className="mt-4 text-sm leading-6 text-emerald-900">
          Усі рейси, які логіст призначить на цей борт, надходитимуть на цей телефон.
        </p>
      </div>

      <div className="mt-auto pt-6">
        <button
          type="button"
          onClick={() => onReleaseVehicle(vehicle.id)}
          className="w-full rounded-lg bg-emerald-700 px-4 py-4 text-base font-semibold text-white shadow-sm hover:bg-emerald-800"
        >
          Здати борт
        </button>
      </div>
    </div>
  );
}

type FastCheckPanelProps = {
  lastVehicle?: Vehicle;
  onAcceptVehicle: (vehicleId: number) => void;
  onChooseAnother: () => void;
};

function FastCheckPanel({ lastVehicle, onAcceptVehicle, onChooseAnother }: FastCheckPanelProps) {
  return (
    <div className="flex min-h-full flex-col rounded-xl border border-blue-200 bg-blue-50 p-5 shadow-sm">
      <div>
        <p className="text-xs font-semibold uppercase text-blue-600">Початок зміни</p>
        <h3 className="mt-3 text-2xl font-semibold leading-tight text-blue-950">
          {lastVehicle ? "Підтвердіть поточний автомобіль" : "Оберіть автомобіль для зміни"}
        </h3>
        <p className="mt-3 text-sm leading-6 text-blue-900">
          {lastVehicle
            ? "Система пам'ятає ваш попередній борт. Якщо сьогодні ви знову працюєте на ньому, підтвердьте це одним натисканням."
            : "Після вибору борта всі нові рейси для цього автомобіля будуть надходити на ваш телефон."}
        </p>
      </div>

      {lastVehicle ? (
        <div className="mt-6 rounded-xl border border-blue-200 bg-white/75 p-4">
          <p className="text-xs font-semibold uppercase text-blue-500">Попередній борт</p>
          <h4 className="mt-2 text-2xl font-semibold text-blue-950">Борт №{lastVehicle.id}</h4>
          <p className="mt-1 text-lg font-semibold text-blue-950">{lastVehicle.model}</p>
          <p className="mt-1 text-sm text-blue-800">{lastVehicle.plate}</p>
        </div>
      ) : null}

      <div className="mt-auto space-y-3 pt-6">
        {lastVehicle ? (
          <button
            type="button"
            onClick={() => onAcceptVehicle(lastVehicle.id)}
            className="w-full rounded-lg bg-blue-700 px-4 py-4 text-base font-semibold text-white shadow-sm hover:bg-blue-800"
          >
            Так, я знову на цьому авто
          </button>
        ) : null}
        <button
          type="button"
          onClick={onChooseAnother}
          className={cx(
            "w-full rounded-lg px-4 py-4 text-base font-semibold shadow-sm",
            lastVehicle
              ? "border border-blue-300 bg-white text-blue-800 hover:border-blue-500"
              : "bg-slate-950 text-white hover:bg-slate-800",
          )}
        >
          Обрати інший борт
        </button>
      </div>
    </div>
  );
}

type VehicleChoicePanelProps = {
  currentDriver: Driver;
  driverSession: DriverSession;
  vehicles: Vehicle[];
  drivers: Driver[];
  onAcceptVehicle: (vehicleId: number) => void;
  onBack: () => void;
};

function VehicleChoicePanel({
  currentDriver,
  driverSession,
  vehicles,
  drivers,
  onAcceptVehicle,
  onBack,
}: VehicleChoicePanelProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
        >
          Назад
        </button>
        <h3 className="mt-4 text-xl font-semibold text-slate-950">Оберіть борт</h3>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Якщо борт зайнятий іншим водієм, його можна примусово прийняти тільки коли фізичні ключі зараз у вас.
        </p>
      </div>

      {vehicles.map((vehicle) => (
        <VehicleShiftRow
          key={vehicle.id}
          vehicle={vehicle}
          currentDriver={currentDriver}
          driverSession={driverSession}
          drivers={drivers}
          onAcceptVehicle={onAcceptVehicle}
        />
      ))}
    </div>
  );
}

type VehicleShiftRowProps = {
  vehicle: Vehicle;
  currentDriver: Driver;
  driverSession: DriverSession;
  drivers: Driver[];
  onAcceptVehicle: (vehicleId: number) => void;
};

function VehicleShiftRow({
  vehicle,
  currentDriver,
  driverSession,
  drivers,
  onAcceptVehicle,
}: VehicleShiftRowProps) {
  const isActive = vehicle.id === driverSession.activeVehicleId;
  const occupiedByOther = Boolean(vehicle.driverId && vehicle.driverId !== currentDriver.id);
  const unavailable = vehicle.status === "repair";

  return (
    <article
      className={cx(
        "rounded-lg border p-3",
        isActive ? "border-emerald-300 bg-emerald-50" : "border-slate-200 bg-white",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-slate-400">Борт №{vehicle.id}</p>
          <h4 className="mt-1 text-base font-semibold text-slate-950">{vehicle.model}</h4>
          <p className="mt-1 text-sm text-slate-500">{vehicle.plate}</p>
        </div>
        <span className={cx(getStatusPillClass(vehicle.status), "shrink-0")}>
          {vehicleStatusLabels[vehicle.status]}
        </span>
      </div>

      <p className="mt-3 text-sm text-slate-600">
        Водій: <span className="font-semibold text-slate-900">{getDriverName(drivers, vehicle.driverId)}</span>
      </p>

      {occupiedByOther ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
          Борт не здано попереднім водієм. Приймайте тільки якщо ключі у вас.
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => onAcceptVehicle(vehicle.id)}
        disabled={isActive || unavailable}
        className={cx(
          "mt-3 w-full rounded-lg px-4 py-3 text-sm font-semibold shadow-sm disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500",
          occupiedByOther ? "bg-amber-600 text-white hover:bg-amber-700" : "bg-slate-950 text-white hover:bg-slate-800",
        )}
      >
        {getVehicleActionLabel({ isActive, occupiedByOther, unavailable })}
      </button>
    </article>
  );
}

function getVehicleActionLabel({
  isActive,
  occupiedByOther,
  unavailable,
}: {
  isActive: boolean;
  occupiedByOther: boolean;
  unavailable: boolean;
}) {
  if (isActive) return "Поточний борт";
  if (unavailable) return "Недоступний: ремонт";
  if (occupiedByOther) return "Примусово прийняти борт";
  return "Прийняти борт";
}

function getShiftVehicleRank(
  vehicle: Vehicle,
  currentDriver: Driver,
  driverSession: DriverSession,
  lastVehicleId?: number,
) {
  if (vehicle.id === driverSession.activeVehicleId) return 0;
  if (vehicle.id === lastVehicleId) return 1;
  if (!vehicle.driverId && vehicle.status !== "repair") return 2;
  if (vehicle.driverId === currentDriver.id) return 3;
  if (vehicle.driverId) return 4;
  if (vehicle.status === "repair") return 5;
  return 6;
}
