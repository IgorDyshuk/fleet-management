import { useMemo, useState } from "react";
import { AppHeader } from "./components/layout/AppHeader";
import {
  demoDate,
  operationDurations,
  orderStatusLabels,
} from "./config/fleet";
import type { ApiMode } from "./config/runtime";
import { driversSeed, ordersSeed, vehiclesSeed } from "./data/demo";
import { DispatcherScreen } from "./features/dispatcher/DispatcherScreen";
import { DriverScreen } from "./features/driver/DriverScreen";
import { LogistScreen } from "./features/logist/LogistScreen";
import { ShiftScreen } from "./features/shift/ShiftScreen";
import { getAssignmentBlocker, isActiveOrder, isQueueOrder } from "./lib/fleet";
import { addMinutes, sortByStart } from "./lib/time";
import type {
  DriverSession,
  Order,
  OrderForm,
  OrderStatus,
  Role,
  Vehicle,
} from "./types/fleet";

type AppProps = {
  apiMode: ApiMode;
};

function App({ apiMode }: AppProps) {
  const [activeRole, setActiveRole] = useState<Role>("logist");
  const [orders, setOrders] = useState<Order[]>(ordersSeed);
  const [vehicles, setVehicles] = useState<Vehicle[]>(vehiclesSeed);
  const [driverSession, setDriverSession] = useState<DriverSession>({
    driverId: "drv-ivanov",
    activeVehicleId: 1,
  });
  const [selectedOrderId, setSelectedOrderId] = useState("PF-126");
  const [selectedVehicleId, setSelectedVehicleId] = useState<
    number | undefined
  >(5);
  const [slotEnd, setSlotEnd] = useState("12:35");
  const [orderCounter, setOrderCounter] = useState(140);
  const [notice, setNotice] = useState(
    "Демо готове: оберіть бланк, борт і призначте рейс.",
  );

  const selectedOrder = orders.find((order) => order.id === selectedOrderId);
  const selectedVehicle = vehicles.find(
    (vehicle) => vehicle.id === selectedVehicleId,
  );
  const queueOrders = useMemo(
    () =>
      orders.filter(isQueueOrder).sort((a, b) => {
        if (a.status === "reassignment" && b.status !== "reassignment")
          return -1;
        if (b.status === "reassignment" && a.status !== "reassignment")
          return 1;
        if (a.priority !== b.priority) return a.priority === "urgent" ? -1 : 1;
        return sortByStart(a, b);
      }),
    [orders],
  );

  const currentDriver =
    driversSeed.find((driver) => driver.id === driverSession.driverId) ??
    driversSeed[0];
  const activeVehicle = vehicles.find(
    (vehicle) => vehicle.id === driverSession.activeVehicleId,
  );
  const completedToday = orders.filter(
    (order) => order.status === "completed",
  ).length;
  const activeFleet = vehicles.filter((vehicle) => vehicle.driverId).length;

  function handleSelectOrder(orderId: string) {
    const order = orders.find((candidate) => candidate.id === orderId);
    setSelectedOrderId(orderId);
    if (order) {
      setSlotEnd(
        order.endTime ||
          addMinutes(order.startTime, operationDurations[order.operation]),
      );
    }
  }

  function handleCreateOrder(form: OrderForm) {
    const id = `PF-${orderCounter}`;
    const order: Order = {
      id,
      priority: form.priority,
      operation: form.operation,
      size: form.size,
      date: form.date,
      startTime: form.startTime,
      endTime: addMinutes(form.startTime, operationDurations[form.operation]),
      pickup: form.pickup,
      dropoff: form.dropoff,
      clientName: form.clientName,
      phone: form.phone,
      comment: form.comment,
      status: "queue",
    };

    setOrders((current) => [order, ...current]);
    setOrderCounter((current) => current + 1);
    setSelectedOrderId(id);
    setSlotEnd(order.endTime);
    setSelectedVehicleId(undefined);
    setNotice(`Бланк ${id} передано логісту.`);
    setActiveRole("logist");
  }

  function handleAssignOrder() {
    if (!selectedOrder || !selectedVehicle || !isQueueOrder(selectedOrder))
      return;

    const blocker = getAssignmentBlocker(
      selectedOrder,
      selectedVehicle,
      orders,
      slotEnd,
    );
    if (blocker) {
      setNotice(`Призначення заблоковано: ${blocker}.`);
      return;
    }

    setOrders((current) =>
      current.map((order) =>
        order.id === selectedOrder.id
          ? {
              ...order,
              status:
                selectedOrder.priority === "urgent"
                  ? "pending_driver"
                  : "assigned",
              vehicleId: selectedVehicle.id,
              endTime: slotEnd,
              reassignmentReason: undefined,
            }
          : order,
      ),
    );
    if (selectedOrder.priority === "urgent" && selectedVehicle.driverId) {
      setDriverSession({
        driverId: selectedVehicle.driverId,
        activeVehicleId: selectedVehicle.id,
      });
      setNotice(
        `${selectedOrder.id} відправлено водію Борту №${selectedVehicle.id}. Відкрийте екран водія, щоб показати push-підтвердження.`,
      );
    } else {
      setNotice(
        `${selectedOrder.id} призначено на Борт №${selectedVehicle.id}.`,
      );
    }
    setSelectedOrderId("");
  }

  function acceptUrgentOrder(orderId: string) {
    const order = orders.find((candidate) => candidate.id === orderId);

    setOrders((current) =>
      current.map((candidate) =>
        candidate.id === orderId
          ? { ...candidate, status: "assigned", reassignmentReason: undefined }
          : candidate,
      ),
    );

    if (order?.vehicleId) {
      setVehicles((current) =>
        current.map((vehicle) =>
          vehicle.id === order.vehicleId
            ? { ...vehicle, status: "busy" }
            : vehicle,
        ),
      );
      setNotice(
        `${orderId}: водій Борту №${order.vehicleId} прийняв терміновий рейс.`,
      );
    }
  }

  function rejectUrgentOrder(orderId: string) {
    const order = orders.find((candidate) => candidate.id === orderId);
    const vehicleId = order?.vehicleId;

    setOrders((current) =>
      current.map((candidate) =>
        candidate.id === orderId
          ? {
              ...candidate,
              status: "queue",
              vehicleId: undefined,
              reassignmentReason: vehicleId
                ? `Водій Борту №${vehicleId} відмовився від рейсу`
                : undefined,
            }
          : candidate,
      ),
    );

    if (order) {
      setSelectedOrderId(order.id);
      setSlotEnd(order.endTime);
    }
    setSelectedVehicleId(undefined);
    setNotice(`${orderId}: водій відмовився. Бланк повернуто в чергу логіста.`);
  }

  function updateOrderStatus(orderId: string, status: OrderStatus) {
    setOrders((current) =>
      current.map((order) =>
        order.id === orderId ? { ...order, status } : order,
      ),
    );

    const order = orders.find((candidate) => candidate.id === orderId);
    if (order?.vehicleId) {
      setVehicles((current) =>
        current.map((vehicle) =>
          vehicle.id === order.vehicleId
            ? { ...vehicle, status: status === "completed" ? "free" : "busy" }
            : vehicle,
        ),
      );
    }

    setNotice(`${orderId}: ${orderStatusLabels[status].toLowerCase()}.`);
  }

  function handleBreakdown(vehicleId: number) {
    const affectedOrders = orders.filter(
      (order) =>
        order.vehicleId === vehicleId &&
        order.date === demoDate &&
        isActiveOrder(order),
    );

    setVehicles((current) =>
      current.map((vehicle) =>
        vehicle.id === vehicleId
          ? { ...vehicle, status: "repair", driverId: undefined }
          : vehicle,
      ),
    );
    setOrders((current) =>
      current.map((order) =>
        order.vehicleId === vehicleId &&
        order.date === demoDate &&
        isActiveOrder(order)
          ? {
              ...order,
              vehicleId: undefined,
              status: "reassignment",
              reassignmentReason: `Слетів Борт №${vehicleId}`,
            }
          : order,
      ),
    );
    setDriverSession((current) =>
      current.activeVehicleId === vehicleId
        ? { ...current, activeVehicleId: undefined }
        : current,
    );
    if (affectedOrders[0]) {
      setSelectedOrderId(affectedOrders[0].id);
      setSlotEnd(affectedOrders[0].endTime);
    }
    setSelectedVehicleId((current) =>
      current === vehicleId ? undefined : current,
    );
    setActiveRole("logist");
    setNotice(
      affectedOrders.length
        ? `Борт №${vehicleId} переведено в ремонт. Рейси повернуто в аварійну чергу.`
        : `Борт №${vehicleId} переведено в ремонт. Активних рейсів для перенесення немає.`,
    );
  }

  function acceptVehicle(vehicleId: number) {
    setVehicles((current) =>
      current.map((vehicle) => {
        if (vehicle.driverId === driverSession.driverId) {
          return {
            ...vehicle,
            driverId: undefined,
            status: vehicle.status === "busy" ? vehicle.status : "offline",
          };
        }
        if (vehicle.id === vehicleId) {
          return {
            ...vehicle,
            driverId: driverSession.driverId,
            status:
              vehicle.status === "offline" || vehicle.status === "repair"
                ? "free"
                : vehicle.status,
          };
        }
        return vehicle;
      }),
    );
    setDriverSession((current) => ({ ...current, activeVehicleId: vehicleId }));
    setNotice(
      `Водій прийняв Борт №${vehicleId}. Усі призначення цього борта доступні в мобільному екрані.`,
    );
  }

  function releaseVehicle(vehicleId: number) {
    setVehicles((current) =>
      current.map((vehicle) =>
        vehicle.id === vehicleId
          ? { ...vehicle, driverId: undefined, status: "offline" }
          : vehicle,
      ),
    );
    setDriverSession((current) => ({ ...current, activeVehicleId: undefined }));
    setNotice(`Борт №${vehicleId} здано. Статус змінено на офлайн.`);
  }

  function adminDetach(vehicleId: number) {
    setVehicles((current) =>
      current.map((vehicle) =>
        vehicle.id === vehicleId
          ? { ...vehicle, driverId: undefined }
          : vehicle,
      ),
    );
    setDriverSession((current) =>
      current.activeVehicleId === vehicleId
        ? { ...current, activeVehicleId: undefined }
        : current,
    );
    setNotice(`Логіст відв'язав водія від Борту №${vehicleId}.`);
  }

  function resetDemo() {
    setActiveRole("logist");
    setOrders(ordersSeed.map((order) => ({ ...order })));
    setVehicles(vehiclesSeed.map((vehicle) => ({ ...vehicle })));
    setDriverSession({
      driverId: "drv-ivanov",
      activeVehicleId: 1,
    });
    setSelectedOrderId("PF-126");
    setSelectedVehicleId(5);
    setSlotEnd("12:35");
    setOrderCounter(140);
    setNotice("Демо скинуто до початкових даних.");
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-950">
      <AppHeader
        activeRole={activeRole}
        apiMode={apiMode}
        queueCount={queueOrders.length}
        activeFleet={activeFleet}
        completedToday={completedToday}
        notice={notice}
        onRoleChange={setActiveRole}
        onResetDemo={resetDemo}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {activeRole === "dispatcher" && (
          <DispatcherScreen onCreateOrder={handleCreateOrder} />
        )}
        {activeRole === "logist" && (
          <LogistScreen
            orders={orders}
            vehicles={vehicles}
            drivers={driversSeed}
            queueOrders={queueOrders}
            selectedOrder={selectedOrder}
            selectedVehicle={selectedVehicle}
            slotEnd={slotEnd}
            onSelectOrder={handleSelectOrder}
            onSelectVehicle={setSelectedVehicleId}
            onSlotEndChange={setSlotEnd}
            onAssign={handleAssignOrder}
            onAdminDetach={adminDetach}
            onBreakdown={handleBreakdown}
          />
        )}
        {activeRole === "driver" && (
          <DriverScreen
            activeVehicle={activeVehicle}
            currentDriver={currentDriver}
            orders={orders}
            onStatusChange={updateOrderStatus}
            onAcceptUrgentOrder={acceptUrgentOrder}
            onRejectUrgentOrder={rejectUrgentOrder}
            onBreakdown={handleBreakdown}
            onOpenShift={() => setActiveRole("shift")}
          />
        )}
        {activeRole === "shift" && (
          <ShiftScreen
            currentDriver={currentDriver}
            driverSession={driverSession}
            vehicles={vehicles}
            drivers={driversSeed}
            onAcceptVehicle={acceptVehicle}
            onReleaseVehicle={releaseVehicle}
          />
        )}
      </main>
    </div>
  );
}

export default App;
