import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  DriverTripStatus,
  FleetUser,
  ShiftEndReason,
  UrgentRejectionReason,
  Vehicle,
} from '@project-fleet/shared';

import type { FleetService, FleetSnapshot } from './types';

const MOCK_DELAY_MS = 180;

const wait = (delayMs: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });

const dateAfterMinutes = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000).toISOString();

const createInitialUsers = (): FleetUser[] => [
  {
    id: 'user-logist-1',
    fullName: 'Олена Марченко',
    role: 'logist',
    isActive: true,
    lastVehicleId: null,
  },
  {
    id: 'user-driver-1',
    fullName: 'Андрій Коваль',
    role: 'driver',
    isActive: true,
    lastVehicleId: 'vehicle-12',
    phone: '+380671112233',
  },
];

const createInitialVehicles = (): Vehicle[] => [
  {
    id: 'vehicle-12',
    boardNumber: 'Борт 12',
    model: 'Mercedes-Benz Vito',
    plateNumber: 'AA 1204 КХ',
    operationalStatus: 'ready',
    supportsStandard: true,
    supportsXl: false,
  },
  {
    id: 'vehicle-18',
    boardNumber: 'Борт 18',
    model: 'Volkswagen Crafter',
    plateNumber: 'KA 8812 АР',
    operationalStatus: 'ready',
    supportsStandard: true,
    supportsXl: true,
  },
  {
    id: 'vehicle-24',
    boardNumber: 'Борт 24',
    model: 'Renault Trafic',
    plateNumber: 'AI 2407 ТЕ',
    operationalStatus: 'repair',
    supportsStandard: true,
    supportsXl: false,
  },
];

const createInitialTrips = (): DriverTrip[] => [
  {
    id: 'trip-urgent-276',
    orderNumber: '№ 276',
    vehicleId: 'vehicle-12',
    priority: 'urgent',
    status: 'pending_driver',
    scheduledAt: dateAfterMinutes(25),
    pickupAddress: 'вул. Велика Васильківська, 102',
    destinationAddress: 'Київський крематорій, вул. Байкова, 16',
    operationName: 'Забір у морг',
    serviceClass: 'standard',
    customerName: 'Ірина Бондаренко',
    customerPhone: '+380 67 555 24 10',
    dispatcherComment: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.',
    rejectionReason: null,
    rejectionComment: null,
    completedAt: null,
  },
  {
    id: 'trip-planned-281',
    orderNumber: '№ 281',
    vehicleId: 'vehicle-12',
    priority: 'planned',
    status: 'assigned',
    scheduledAt: dateAfterMinutes(180),
    pickupAddress: 'просп. Голосіївський, 54',
    destinationAddress: 'Берковецьке кладовище',
    operationName: 'Процесія на кладовище',
    serviceClass: 'standard',
    customerName: 'Микола Савчук',
    customerPhone: '+380 93 411 08 22',
    dispatcherComment: 'Очікувати біля центрального входу.',
    rejectionReason: null,
    rejectionComment: null,
    completedAt: null,
  },
  {
    id: 'trip-planned-284',
    orderNumber: '№ 284',
    vehicleId: 'vehicle-18',
    priority: 'planned',
    status: 'assigned',
    scheduledAt: dateAfterMinutes(75),
    pickupAddress: 'вул. Антоновича, 46',
    destinationAddress: 'Київська міська клінічна лікарня № 10',
    operationName: 'Транзит на кремацію',
    serviceClass: 'vip',
    customerName: 'Олександр Петренко',
    customerPhone: '+380 50 702 19 44',
    dispatcherComment: 'Очікувати біля центрального входу.',
    rejectionReason: null,
    rejectionComment: null,
    completedAt: null,
  },
];

const cloneSnapshot = (
  sourceUsers: FleetUser[],
  sourceVehicles: Vehicle[],
  sourceShifts: DriverShift[],
  sourceTrips: DriverTrip[],
): FleetSnapshot => ({
  users: sourceUsers.map((user) => ({ ...user })),
  vehicles: sourceVehicles.map((vehicle) => ({ ...vehicle })),
  shifts: sourceShifts.map((shift) => ({ ...shift })),
  trips: sourceTrips.map((trip) => ({ ...trip })),
});

export const createInitialFleetSnapshot = (): FleetSnapshot =>
  cloneSnapshot(
    createInitialUsers(),
    createInitialVehicles(),
    [],
    createInitialTrips(),
  );

const activeTripStatuses: DriverTripStatus[] = [
  'departed_to_pickup',
  'arrived_pickup',
  'departed_to_destination',
];

const nextTripStatus: Partial<Record<DriverTripStatus, DriverTripStatus>> = {
  assigned: 'departed_to_pickup',
  departed_to_pickup: 'arrived_pickup',
  arrived_pickup: 'departed_to_destination',
  departed_to_destination: 'completed',
};

export interface MockFleetServiceHooks {
  onBreakdown?: (
    shift: DriverShift,
    input: { comment?: string; reason: BreakdownReason },
  ) => void | Promise<void>;
  onShiftEnded?: (shift: DriverShift) => void | Promise<void>;
  onShiftStarted?: (shift: DriverShift) => void | Promise<void>;
  onTripAccepted?: (trip: DriverTrip) => void | Promise<void>;
  onTripRejected?: (trip: DriverTrip) => void | Promise<void>;
  onUrgentTripVehicleProblem?: (
    trip: DriverTrip,
    shift: DriverShift,
    input: { comment?: string; reason: BreakdownReason },
  ) => void | Promise<void>;
  onTripAdvanced?: (trip: DriverTrip) => void | Promise<void>;
}

export interface MockFleetServiceOptions {
  delayMs?: number;
  hooks?: MockFleetServiceHooks;
  snapshot?: FleetSnapshot;
}

export class MockFleetService implements FleetService {
  private users: FleetUser[];

  private vehicles: Vehicle[];

  private shifts: DriverShift[];

  private trips: DriverTrip[];

  private readonly delayMs: number;

  private readonly hooks: MockFleetServiceHooks;

  private shiftSequence: number;

  private readonly tripOperations = new Set<string>();

  private readonly listeners = new Set<() => void>();

  constructor({
    delayMs = MOCK_DELAY_MS,
    hooks = {},
    snapshot = createInitialFleetSnapshot(),
  }: MockFleetServiceOptions = {}) {
    const initialSnapshot = cloneSnapshot(
      snapshot.users,
      snapshot.vehicles,
      snapshot.shifts,
      snapshot.trips,
    );

    this.users = initialSnapshot.users;
    this.vehicles = initialSnapshot.vehicles;
    this.shifts = initialSnapshot.shifts;
    this.trips = initialSnapshot.trips;
    this.delayMs = delayMs;
    this.hooks = hooks;
    this.shiftSequence = initialSnapshot.shifts.length;
  }

  private getActor(actorUserId: string) {
    const actor = this.users.find((user) => user.id === actorUserId);
    if (!actor || !actor.isActive) {
      throw new Error('Користувача не знайдено або його обліковий запис заблоковано.');
    }

    return actor;
  }

  private getActiveShiftForDriver(driverId: string) {
    const shift = this.shifts.find(
      (candidate) => candidate.driverId === driverId && candidate.status === 'active',
    );
    if (!shift) {
      throw new Error('Активну зміну водія не знайдено.');
    }

    return shift;
  }

  private getDriverTrip(actorUserId: string, tripId: string) {
    const actor = this.getActor(actorUserId);
    if (actor.role !== 'driver') {
      throw new Error('Ця дія доступна лише водієві.');
    }

    const shift = this.getActiveShiftForDriver(actor.id);
    const tripIndex = this.trips.findIndex((trip) => trip.id === tripId);
    const trip = this.trips[tripIndex];

    if (!trip || trip.vehicleId !== shift.vehicleId) {
      throw new Error('Рейс не належить активному борту водія.');
    }

    return { trip, tripIndex, shift };
  }

  private beginTripOperation(tripId: string) {
    if (this.tripOperations.has(tripId)) {
      throw new Error('Операція з цим рейсом уже виконується. Зачекайте на результат.');
    }

    this.tripOperations.add(tripId);
  }

  private finishTripOperation(tripId: string) {
    this.tripOperations.delete(tripId);
  }

  private completeShift(
    shiftIndex: number,
    actorUserId: string,
    endReason: ShiftEndReason,
  ) {
    const completedShift: DriverShift = {
      ...this.shifts[shiftIndex],
      status: 'completed',
      endedAt: new Date().toISOString(),
      endedByUserId: actorUserId,
      endReason,
    };

    this.shifts = this.shifts.map((candidate, index) =>
      index === shiftIndex ? completedShift : candidate,
    );
    return completedShift;
  }

  getCurrentSnapshot(): FleetSnapshot {
    return cloneSnapshot(this.users, this.vehicles, this.shifts, this.trips);
  }

  removeUser(userId: string) {
    this.users = this.users.filter((user) => user.id !== userId);
    this.notify();
  }

  async getSnapshot(): Promise<FleetSnapshot> {
    await wait(this.delayMs);
    return cloneSnapshot(this.users, this.vehicles, this.shifts, this.trips);
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** Scenario bridge: Orders are projected as driver trips for the same board. */
  synchronizeTrip(trip: DriverTrip) {
    const index = this.trips.findIndex((candidate) => candidate.id === trip.id);
    if (index === -1) {
      this.trips = [ { ...trip }, ...this.trips ];
    } else {
      this.trips = this.trips.map((candidate, candidateIndex) =>
        candidateIndex === index ? { ...trip } : candidate,
      );
    }
    this.notify();
  }

  closeTripForOrder(orderId: string, status: Extract<DriverTripStatus, 'cancelled' | 'rejected' | 'reassignment'>) {
    let changed = false;
    this.trips = this.trips.map((trip) => {
      if (trip.orderId !== orderId || ['completed', 'cancelled', 'rejected', 'reassignment'].includes(trip.status)) {
        return trip;
      }
      changed = true;
      return { ...trip, status };
    });
    if (changed) this.notify();
  }

  reset(snapshot: FleetSnapshot) {
    const next = cloneSnapshot(snapshot.users, snapshot.vehicles, snapshot.shifts, snapshot.trips);
    this.users = next.users;
    this.vehicles = next.vehicles;
    this.shifts = next.shifts;
    this.trips = next.trips;
    this.shiftSequence = next.shifts.length;
    this.tripOperations.clear();
    this.notify();
  }

  /** Shared-scenario bridge for admin changes to a vehicle. */
  synchronizeVehicle(vehicle: Vehicle) {
    const index = this.vehicles.findIndex((candidate) => candidate.id === vehicle.id);
    if (index === -1) {
      this.vehicles.push({ ...vehicle });
      this.notify();
      return;
    }
    this.vehicles[index] = { ...vehicle };
    this.notify();
  }

  removeVehicle(vehicleId: string) {
    this.vehicles = this.vehicles.filter((vehicle) => vehicle.id !== vehicleId);
    this.notify();
  }

  /** Shared-scenario bridge for admin changes to a worker. */
  synchronizeUser(user: FleetUser) {
    const index = this.users.findIndex((candidate) => candidate.id === user.id);
    if (index === -1) {
      this.users.push({ ...user });
      this.notify();
      return;
    }
    this.users[index] = { ...user };
    this.notify();
  }

  /**
   * Keeps the driver-facing vehicle picker in sync with an assignment made
   * from the administrative Vehicles area. `lastVehicleId` is the legacy
   * driver-screen field used for the driver's assigned/preferred board.
   */
  synchronizeDriverVehicleAssignment(
    vehicleId: string,
    assignedDriver: FleetUser | null,
  ) {
    this.users = this.users.map((user) =>
      user.lastVehicleId === vehicleId
        ? { ...user, lastVehicleId: null }
        : user,
    );

    if (!assignedDriver) {
      this.notify();
      return;
    }

    const nextDriver = { ...assignedDriver, lastVehicleId: vehicleId };
    const index = this.users.findIndex(
      (user) => user.id === nextDriver.id,
    );
    if (index === -1) {
      this.users.push(nextDriver);
      this.notify();
      return;
    }

    this.users[index] = {
      ...this.users[index],
      ...nextDriver,
      lastVehicleId: vehicleId,
    };
    this.notify();
  }

  async startShift(driverId: string, vehicleId: string): Promise<DriverShift> {
    await wait(this.delayMs);

    const driver = this.getActor(driverId);
    if (driver.role !== 'driver') {
      throw new Error('Розпочати зміну може лише водій.');
    }

    const vehicle = this.vehicles.find((candidate) => candidate.id === vehicleId);
    if (!vehicle) {
      throw new Error('Обраний автомобіль не знайдено.');
    }

    if (vehicle.operationalStatus !== 'ready') {
      throw new Error('Цей автомобіль зараз не готовий до зміни.');
    }

    if (
      this.shifts.some(
        (shift) => shift.driverId === driverId && shift.status === 'active',
      )
    ) {
      throw new Error('У водія вже є активна зміна.');
    }

    if (
      this.shifts.some(
        (shift) => shift.vehicleId === vehicleId && shift.status === 'active',
      )
    ) {
      throw new Error('Цей автомобіль уже зайнятий іншим водієм.');
    }

    const shift: DriverShift = {
      id: `mock-shift-${Date.now()}-${++this.shiftSequence}`,
      driverId,
      vehicleId,
      status: 'active',
      startedAt: new Date().toISOString(),
      endedAt: null,
      endedByUserId: null,
      endReason: null,
    };

    driver.lastVehicleId = vehicleId;
    this.shifts = [shift, ...this.shifts];
    await this.hooks.onShiftStarted?.({ ...shift });
    this.notify();
    return { ...shift };
  }

  async endShift(actorUserId: string, shiftId: string): Promise<DriverShift> {
    await wait(this.delayMs);

    const actor = this.getActor(actorUserId);
    const shiftIndex = this.shifts.findIndex((shift) => shift.id === shiftId);
    const shift = this.shifts[shiftIndex];

    if (!shift || shift.status !== 'active') {
      throw new Error('Активну зміну не знайдено.');
    }

    const driverFinishesOwnShift =
      actor.role === 'driver' && actor.id === shift.driverId;
    const logistForcesFinish = actor.role === 'logist' || actor.role === 'admin';

    if (!driverFinishesOwnShift && !logistForcesFinish) {
      throw new Error('Недостатньо прав для завершення цієї зміни.');
    }

    if (driverFinishesOwnShift) {
      const hasBlockingTrip = this.trips.some(
        (trip) =>
          trip.vehicleId === shift.vehicleId &&
          (trip.status === 'pending_driver' ||
            activeTripStatuses.includes(trip.status) ||
            (trip.priority === 'urgent' && trip.status === 'assigned')),
      );
      if (hasBlockingTrip) {
        throw new Error(
          'Неможливо завершити зміну під час активного рейсу або очікування термінового рішення.',
        );
      }
    }

    const completedShift = this.completeShift(
      shiftIndex,
      actor.id,
      driverFinishesOwnShift ? 'driver_finished' : 'logist_forced',
    );
    await this.hooks.onShiftEnded?.({ ...completedShift });
    this.notify();
    return { ...completedShift };
  }

  async acceptUrgentTrip(actorUserId: string, tripId: string): Promise<DriverTrip> {
    this.beginTripOperation(tripId);
    try {
      await wait(this.delayMs);
      const { trip, tripIndex } = this.getDriverTrip(actorUserId, tripId);

      if (trip.priority !== 'urgent' || trip.status !== 'pending_driver') {
        throw new Error('Цей рейс не очікує рішення водія.');
      }

      const acceptedTrip: DriverTrip = { ...trip, status: 'assigned' };
      this.trips = this.trips.map((candidate, index) =>
        index === tripIndex ? acceptedTrip : candidate,
      );
      await this.hooks.onTripAccepted?.({ ...acceptedTrip });
      this.notify();
      return { ...acceptedTrip };
    } finally {
      this.finishTripOperation(tripId);
    }
  }

  async rejectUrgentTrip(
    actorUserId: string,
    tripId: string,
    reason: UrgentRejectionReason,
    comment = '',
  ): Promise<DriverTrip> {
    this.beginTripOperation(tripId);
    try {
      await wait(this.delayMs);
      const { trip, tripIndex } = this.getDriverTrip(actorUserId, tripId);

      if (trip.priority !== 'urgent' || trip.status !== 'pending_driver') {
        throw new Error('Цей рейс уже не очікує рішення водія.');
      }

      if (reason === 'other' && !comment.trim()) {
        throw new Error('Для іншої причини додайте короткий коментар.');
      }

      const rejectedTrip: DriverTrip = {
        ...trip,
        status: 'rejected',
        rejectionReason: reason,
        rejectionComment: comment.trim() || null,
      };
      this.trips = this.trips.map((candidate, index) =>
        index === tripIndex ? rejectedTrip : candidate,
      );
      await this.hooks.onTripRejected?.({ ...rejectedTrip });
      this.notify();
      return { ...rejectedTrip };
    } finally {
      this.finishTripOperation(tripId);
    }
  }

  /**
   * A driver can report that the urgent offer exposed a real board breakdown.
   * This is one mock operation: the offer is closed, the board is taken out of
   * service, and its active shift is completed together.
   */
  async reportUrgentTripVehicleProblem(
    actorUserId: string,
    tripId: string,
    reason: BreakdownReason,
    comment = '',
  ): Promise<DriverShift> {
    this.beginTripOperation(tripId);
    try {
      await wait(this.delayMs);
      const { trip, tripIndex, shift } = this.getDriverTrip(actorUserId, tripId);

      if (trip.priority !== 'urgent' || trip.status !== 'pending_driver') {
        throw new Error('Цей рейс уже не очікує рішення водія.');
      }

      if (reason === 'other' && !comment.trim()) {
        throw new Error('Для іншої причини додайте короткий коментар.');
      }

      const rejectedTrip: DriverTrip = {
        ...trip,
        rejectionComment: comment.trim() || null,
        rejectionReason: 'vehicle_problem',
        status: 'rejected',
      };
      this.vehicles = this.vehicles.map((vehicle) =>
        vehicle.id === shift.vehicleId
          ? { ...vehicle, operationalStatus: 'repair' }
          : vehicle,
      );
      this.trips = this.trips.map((candidate, index) => {
        if (index === tripIndex) return rejectedTrip;
        if (
          candidate.vehicleId === shift.vehicleId
          && !['completed', 'cancelled', 'rejected'].includes(candidate.status)
        ) {
          return { ...candidate, status: 'reassignment' };
        }
        return candidate;
      });

      const shiftIndex = this.shifts.findIndex((candidate) => candidate.id === shift.id);
      const completedShift = this.completeShift(shiftIndex, actorUserId, 'breakdown');
      await this.hooks.onUrgentTripVehicleProblem?.(
        { ...rejectedTrip },
        { ...completedShift },
        { comment: comment.trim() || undefined, reason },
      );
      this.notify();
      return { ...completedShift };
    } finally {
      this.finishTripOperation(tripId);
    }
  }

  async advanceTrip(actorUserId: string, tripId: string): Promise<DriverTrip> {
    this.beginTripOperation(tripId);
    try {
      await wait(this.delayMs);
      const { trip, tripIndex } = this.getDriverTrip(actorUserId, tripId);
      const nextStatus = nextTripStatus[trip.status];

      if (!nextStatus) {
        throw new Error('Для поточного стану рейсу немає наступної дії.');
      }

      if (
        trip.status === 'assigned' &&
        this.trips.some(
          (candidate) =>
            candidate.id !== trip.id &&
            candidate.vehicleId === trip.vehicleId &&
            activeTripStatuses.includes(candidate.status),
        )
      ) {
        throw new Error('Спочатку завершіть поточний рейс цього борта.');
      }

      const updatedTrip: DriverTrip = {
        ...trip,
        status: nextStatus,
        completedAt: nextStatus === 'completed' ? new Date().toISOString() : null,
      };
      this.trips = this.trips.map((candidate, index) =>
        index === tripIndex ? updatedTrip : candidate,
      );
      await this.hooks.onTripAdvanced?.({ ...updatedTrip });
      this.notify();
      return { ...updatedTrip };
    } finally {
      this.finishTripOperation(tripId);
    }
  }

  async reportBreakdown(
    actorUserId: string,
    shiftId: string,
    reason: BreakdownReason,
    comment = '',
  ): Promise<DriverShift> {
    await wait(this.delayMs);
    const actor = this.getActor(actorUserId);
    const shiftIndex = this.shifts.findIndex((shift) => shift.id === shiftId);
    const shift = this.shifts[shiftIndex];

    if (actor.role !== 'driver' || !shift || shift.driverId !== actor.id) {
      throw new Error('Повідомити про поломку може лише водій активної зміни.');
    }

    if (shift.status !== 'active') {
      throw new Error('Зміну вже завершено.');
    }

    if (reason === 'other' && !comment.trim()) {
      throw new Error('Для іншої причини додайте короткий коментар.');
    }

    this.vehicles = this.vehicles.map((vehicle) =>
      vehicle.id === shift.vehicleId
        ? { ...vehicle, operationalStatus: 'repair' }
        : vehicle,
    );
    this.trips = this.trips.map((trip) =>
      trip.vehicleId === shift.vehicleId &&
      !['completed', 'cancelled', 'rejected'].includes(trip.status)
        ? { ...trip, status: 'reassignment' }
        : trip,
    );

    const completedShift = this.completeShift(shiftIndex, actor.id, 'breakdown');
    await this.hooks.onBreakdown?.(
      { ...completedShift },
      { comment: comment.trim() || undefined, reason },
    );
    this.notify();
    return { ...completedShift };
  }
}

export const createMockFleetService = (
  options: MockFleetServiceOptions = {},
): FleetService => new MockFleetService(options);

export const mockFleetService = createMockFleetService();
