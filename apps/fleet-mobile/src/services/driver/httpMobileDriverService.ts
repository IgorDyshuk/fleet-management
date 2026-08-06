import {
  ApiError,
  isApiError,
  type ApiTransport,
  type DeviceIdentity,
  type DriverBootstrapState,
  type DriverService,
} from '@project-fleet/api-client';
import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  FleetUser,
  UrgentRejectionReason,
  Vehicle,
} from '@project-fleet/shared';

import { getBreakdownRequestComment } from '../../features/fleet/breakdownReasons.ts';
import {
  type AdminRecentEventsJournal,
  vehicleEventVisual,
} from '../admin/adminRecentEventsJournal.ts';

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidResponse = (reason: string) =>
  new ApiError({
    code: 'DRIVER_RESPONSE_INVALID',
    details: { reason },
    kind: 'invalid_response',
    message: 'Сервер повернув некоректні дані для зміни водія.',
  });

const requiredString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'string' || candidate.trim().length === 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const requiredInteger = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (
    typeof candidate !== 'number' ||
    !Number.isInteger(candidate) ||
    candidate < 1
  ) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const nullableString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (candidate === null || candidate === undefined) {
    return null;
  }
  if (typeof candidate !== 'string') {
    throw invalidResponse(`${key} is invalid.`);
  }
  return candidate;
};

type HttpVehicle = {
  activeShift: { id: string; startedAt: string } | null;
  assignedDriver: { fullName: string; id: string } | null;
  id: string;
  isActive: boolean;
  name: string;
  registrationNumber: string;
  serviceClass: 'standard' | 'vip';
  status: 'available' | 'in_use' | 'maintenance' | 'inactive';
  version: number;
};

const readVehicle = (input: unknown): HttpVehicle => {
  if (!isRecord(input)) {
    throw invalidResponse('vehicle is missing or invalid.');
  }

  const serviceClass = requiredString(input, 'serviceClass');
  if (serviceClass !== 'standard' && serviceClass !== 'vip') {
    throw invalidResponse('vehicle.serviceClass is unsupported.');
  }

  const status = requiredString(input, 'status');
  if (
    status !== 'available' &&
    status !== 'in_use' &&
    status !== 'maintenance' &&
    status !== 'inactive'
  ) {
    throw invalidResponse('vehicle.status is unsupported.');
  }

  const assignedDriver = input.assignedDriver;
  const activeShift = input.activeShift;
  const parsedActiveShift =
    activeShift === null
      ? null
      : isRecord(activeShift)
        ? {
            id: requiredString(activeShift, 'id'),
            startedAt: requiredString(activeShift, 'startedAt'),
          }
        : (() => {
            throw invalidResponse('vehicle.activeShift is invalid.');
          })();
  const parsedAssignedDriver =
    assignedDriver === null
      ? null
      : isRecord(assignedDriver)
        ? {
            fullName: requiredString(assignedDriver, 'fullName'),
            id: requiredString(assignedDriver, 'id'),
          }
        : (() => {
            throw invalidResponse('vehicle.assignedDriver is invalid.');
          })();

  return {
    activeShift: parsedActiveShift,
    assignedDriver: parsedActiveShift === null ? null : parsedAssignedDriver,
    id: requiredString(input, 'id'),
    isActive:
      typeof input.isActive === 'boolean'
        ? input.isActive
        : (() => {
            throw invalidResponse('vehicle.isActive is invalid.');
          })(),
    name: requiredString(input, 'name'),
    registrationNumber: requiredString(input, 'registrationNumber'),
    serviceClass,
    status,
    version: requiredInteger(input, 'version'),
  };
};

const mapVehicle = (vehicle: HttpVehicle): Vehicle => ({
  assignedDriverId: vehicle.assignedDriver?.id ?? null,
  boardNumber: vehicle.name,
  id: vehicle.id,
  model: vehicle.serviceClass === 'vip' ? 'VIP' : 'Стандартний',
  operationalStatus:
    vehicle.status === 'maintenance'
      ? 'repair'
      : vehicle.status === 'inactive'
        ? 'inactive'
        : 'ready',
  plateNumber: vehicle.registrationNumber,
  supportsStandard: true,
  supportsXl: false,
});

const readCurrentUser = (input: unknown): FleetUser => {
  if (!isRecord(input)) {
    throw invalidResponse('current user is missing or invalid.');
  }

  const role = requiredString(input, 'role');
  if (role !== 'driver') {
    throw new ApiError({
      code: 'DRIVER_ROLE_REQUIRED',
      kind: 'forbidden',
      message: 'Ця дія доступна лише водієві.',
      status: 403,
    });
  }

  const isActive = input.isActive;
  if (typeof isActive !== 'boolean') {
    throw invalidResponse('current user isActive is invalid.');
  }

  return {
    fullName: requiredString(input, 'fullName'),
    id: requiredString(input, 'id'),
    isActive,
    lastVehicleId: nullableString(input, 'lastVehicleId'),
    role,
  };
};

type HttpShift = {
  driverId: string;
  endedAt: string | null;
  id: string;
  orders: readonly unknown[];
  status: 'active' | 'completed' | 'force_ended' | 'breakdown';
  startedAt: string;
  vehicleId: string;
  version: number;
};

const readShift = (input: unknown): HttpShift => {
  if (!isRecord(input)) {
    throw invalidResponse('shift is missing or invalid.');
  }

  const status = requiredString(input, 'status');
  if (
    status !== 'active' &&
    status !== 'completed' &&
    status !== 'force_ended' &&
    status !== 'breakdown'
  ) {
    throw invalidResponse('shift.status is unsupported.');
  }

  const orders = input.orders;
  if (orders !== undefined && !Array.isArray(orders)) {
    throw invalidResponse('shift.orders is invalid.');
  }

  return {
    driverId: requiredString(input, 'driverId'),
    endedAt: nullableString(input, 'endedAt'),
    id: requiredString(input, 'id'),
    orders: orders ?? [],
    startedAt: requiredString(input, 'startedAt'),
    status,
    vehicleId: requiredString(input, 'vehicleId'),
    version: requiredInteger(input, 'version'),
  };
};

const mapShift = (shift: HttpShift): DriverShift => ({
  driverId: shift.driverId,
  endedAt: shift.endedAt,
  endedByUserId: null,
  endReason:
    shift.status === 'breakdown'
      ? 'breakdown'
      : shift.status === 'force_ended'
        ? 'logist_forced'
        : shift.status === 'completed'
          ? 'driver_finished'
          : null,
  id: shift.id,
  startedAt: shift.startedAt,
  status: shift.status === 'active' ? 'active' : 'completed',
  vehicleId: shift.vehicleId,
});

const createIdempotencyKey = (operation: string) =>
  `mobile-driver-${operation}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 12)}`;

const toBreakdownReasonCode = (reason: BreakdownReason) =>
  reason === 'wheel' ? 'tire' : reason;

const breakdownReasonLabels: Record<BreakdownReason, string> = {
  accident: 'ДТП',
  electrical: 'Електрообладнання',
  engine: 'Двигун',
  other: 'Інша причина',
  wheel: 'Колесо',
};

const canReconcileBreakdownOutcome = (error: unknown) =>
  isApiError(error) &&
  (error.kind === 'network' ||
    error.kind === 'timeout' ||
    error.kind === 'invalid_response');

/**
 * HTTP adapter for the first driver integration stage. It intentionally
 * connects the real vehicle and shift lifecycle only; order commands remain
 * a separate stage because they require their own accepted/reject/transition
 * contract and UI reconciliation rules.
 */
export class HttpMobileDriverService implements DriverService {
  private readonly deviceIdentity: DeviceIdentity;

  private readonly transport: ApiTransport;

  private readonly recentEventsJournal: AdminRecentEventsJournal | null;

  private currentActor: FleetUser | null = null;

  private knownVehicles = new Map<string, HttpVehicle>();

  private registeredDeviceId: string | null = null;

  private registerDeviceOperation: Promise<string> | null = null;

  constructor(
    transport: ApiTransport,
    deviceIdentity: DeviceIdentity,
    recentEventsJournal: AdminRecentEventsJournal | null = null,
  ) {
    this.transport = transport;
    this.deviceIdentity = deviceIdentity;
    this.recentEventsJournal = recentEventsJournal;
  }

  async getBootstrapState(): Promise<DriverBootstrapState> {
    const [currentUser, vehiclesResponse, currentShiftResponse, lastShiftResponse] =
      await Promise.all([
        this.transport.request<unknown>({
          authenticated: true,
          method: 'GET',
          path: '/api/v1/me',
        }),
        this.transport.request<unknown>({
          authenticated: true,
          method: 'GET',
          path: '/api/v1/vehicles',
        }),
        this.transport.request<unknown>({
          authenticated: true,
          method: 'GET',
          path: '/api/v1/shifts/current',
        }),
        this.readLastCompletedShift(),
      ]);

    if (!Array.isArray(vehiclesResponse)) {
      throw invalidResponse('vehicles list is invalid.');
    }

    const actor = readCurrentUser(currentUser);
    const httpVehicles = vehiclesResponse.map(readVehicle);
    this.currentActor = actor;
    this.knownVehicles = new Map(
      httpVehicles.map((vehicle) => [vehicle.id, vehicle]),
    );
    const currentShift = currentShiftResponse === null ? null : readShift(currentShiftResponse);
    const lastShift = lastShiftResponse === null ? null : readShift(lastShiftResponse);
    const shifts = this.createSnapshotShifts(httpVehicles, currentShift, lastShift);
    const users = this.createSnapshotUsers(
      actor,
      httpVehicles,
      currentShift,
      lastShift,
    );

    return {
      shifts,
      // Orders and their driver commands are intentionally connected in the
      // next stage. Do not expose partially interactive trips from HTTP here.
      trips: [],
      users,
      vehicles: httpVehicles.map(mapVehicle),
    };
  }

  async startShift(vehicleId: string): Promise<DriverShift> {
    const [deviceId, vehicleResponse] = await Promise.all([
      this.ensureRegisteredDevice(),
      this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}`,
      }),
    ]);
    const vehicle = readVehicle(vehicleResponse);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        confirmPhysicalKeys: true,
        deviceId,
        expectedVehicleVersion: vehicle.version,
        vehicleId,
      },
      idempotencyKey: createIdempotencyKey('start-shift'),
      method: 'POST',
      path: '/api/v1/shifts/start',
    });

    if (!isRecord(response)) {
      throw invalidResponse('start shift response is invalid.');
    }
    const shift = mapShift(readShift(response.shift));
    this.recordShiftEvent('Зміну розпочато', shift, vehicle);
    return shift;
  }

  async endShift(shiftId: string): Promise<DriverShift> {
    const shiftResponse = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/shifts/${encodeURIComponent(shiftId)}`,
    });
    const shift = readShift(shiftResponse);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedShiftVersion: shift.version },
      idempotencyKey: createIdempotencyKey('end-shift'),
      method: 'POST',
      path: `/api/v1/shifts/${encodeURIComponent(shiftId)}/end`,
    });
    const endedShift = mapShift(readShift(response));
    this.recordShiftEvent('Зміну завершено', endedShift);
    return endedShift;
  }

  async endShiftAndLogout(shiftId: string): Promise<DriverShift> {
    const shiftResponse = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/shifts/${encodeURIComponent(shiftId)}`,
    });
    const shift = readShift(shiftResponse);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        expectedShiftId: shift.id,
        expectedShiftVersion: shift.version,
      },
      idempotencyKey: createIdempotencyKey('end-shift-and-logout'),
      method: 'POST',
      path: '/api/v1/shifts/current/end-and-logout',
    });
    if (!isRecord(response)) {
      throw invalidResponse('end and logout response is invalid.');
    }
    const endedShift = mapShift(readShift(response.shift));
    this.recordShiftEvent('Зміну завершено', endedShift);
    return endedShift;
  }

  acceptUrgentTrip(_tripId: string): Promise<DriverTrip> {
    return this.ordersNotConnected('acceptUrgentTrip');
  }

  rejectUrgentTrip(
    _tripId: string,
    _reason: UrgentRejectionReason,
    _comment?: string,
  ): Promise<DriverTrip> {
    return this.ordersNotConnected('rejectUrgentTrip');
  }

  reportUrgentTripVehicleProblem(
    _tripId: string,
    _reason: BreakdownReason,
    _comment?: string,
  ): Promise<DriverShift> {
    return this.ordersNotConnected('reportUrgentTripVehicleProblem');
  }

  advanceTrip(_tripId: string): Promise<DriverTrip> {
    return this.ordersNotConnected('advanceTrip');
  }

  reportBreakdown(
    shiftId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift> {
    return this.reportBreakdownFromActiveShift(shiftId, reason, comment);
  }

  private async reportBreakdownFromActiveShift(
    shiftId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift> {
    const shiftResponse = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/shifts/${encodeURIComponent(shiftId)}`,
    });
    const shift = readShift(shiftResponse);
    const vehicleResponse = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/vehicles/${encodeURIComponent(shift.vehicleId)}`,
    });
    const vehicle = readVehicle(vehicleResponse);
    // Keep one key for this logical command. A response/parser failure must not
    // create a second breakdown command because the first one may already have
    // ended the shift and put the vehicle into maintenance.
    const idempotencyKey = createIdempotencyKey('report-breakdown');

    try {
      const response = await this.transport.request<unknown>({
        authenticated: true,
        body: {
          comment: getBreakdownRequestComment(reason, comment),
          expectedVersion: vehicle.version,
          reasonCode: toBreakdownReasonCode(reason),
        },
        idempotencyKey,
        method: 'POST',
        path: `/api/v1/vehicles/${encodeURIComponent(shift.vehicleId)}/breakdown`,
      });

      if (!isRecord(response) || response.shift === null || response.shift === undefined) {
        throw invalidResponse('breakdown response is invalid.');
      }

      const completedShift = mapShift(readShift(response.shift));
      this.recordBreakdownEvent(completedShift, vehicle, reason);
      return completedShift;
    } catch (error) {
      if (!canReconcileBreakdownOutcome(error)) {
        throw error;
      }

      const completedShift = await this.reconcileBreakdownOutcome(shift);
      this.recordBreakdownEvent(completedShift, vehicle, reason);
      return completedShift;
    }
  }

  /**
   * A timeout or a malformed success payload is ambiguous: the server may
   * have committed the transaction already. Read the authoritative shift and
   * vehicle state instead of retrying the mutation.
   */
  private async reconcileBreakdownOutcome(
    requestedShift: HttpShift,
  ): Promise<DriverShift> {
    const [currentShiftResponse, shiftResponse, vehicleResponse] = await Promise.all([
      this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: '/api/v1/shifts/current',
      }),
      this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: `/api/v1/shifts/${encodeURIComponent(requestedShift.id)}`,
      }),
      this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: `/api/v1/vehicles/${encodeURIComponent(requestedShift.vehicleId)}`,
      }),
    ]);

    const completedShift = readShift(shiftResponse);
    const currentShift =
      currentShiftResponse === null ? null : readShift(currentShiftResponse);
    const vehicle = readVehicle(vehicleResponse);

    if (
      completedShift.id !== requestedShift.id ||
      completedShift.driverId !== requestedShift.driverId ||
      completedShift.status === 'active' ||
      completedShift.endedAt === null ||
      currentShift?.id === requestedShift.id ||
      vehicle.status !== 'maintenance' ||
      vehicle.activeShift !== null
    ) {
      throw invalidResponse('breakdown outcome could not be reconciled.');
    }

    return mapShift(completedShift);
  }

  private createSnapshotUsers(
    actor: FleetUser,
    vehicles: readonly HttpVehicle[],
    currentShift: HttpShift | null,
    lastShift: HttpShift | null,
  ): FleetUser[] {
    // A manual assignment can be made by an administrator before the driver
    // starts a shift. Prefer that live Vehicle relation over a possibly stale
    // historical `lastVehicleId` returned by /me.
    const assignedVehicle = vehicles.find(
      (vehicle) => vehicle.assignedDriver?.id === actor.id,
    );
    const lastVehicleId =
      currentShift?.vehicleId ??
      lastShift?.vehicleId ??
      assignedVehicle?.id ??
      actor.lastVehicleId;
    const users = new Map<string, FleetUser>([
      [
        actor.id,
        {
          ...actor,
          // /me may intentionally omit a historical vehicle after the shift
          // has ended. The canonical last completed shift is the reliable
          // source for the "Ваш останній борт" re-acceptance proposal.
          lastVehicleId,
        },
      ],
    ]);
    for (const vehicle of vehicles) {
      if (vehicle.assignedDriver) {
        users.set(vehicle.assignedDriver.id, {
          fullName: vehicle.assignedDriver.fullName,
          id: vehicle.assignedDriver.id,
          isActive: true,
          lastVehicleId: vehicle.id,
          role: 'driver',
        });
      }
    }
    return [...users.values()];
  }

  private recordShiftEvent(
    title: 'Зміну завершено' | 'Зміну розпочато',
    shift: DriverShift,
    knownVehicle?: HttpVehicle,
  ) {
    const vehicle = knownVehicle ?? this.knownVehicles.get(shift.vehicleId);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description:
        [this.currentActor?.fullName, vehicle?.registrationNumber]
          .filter(Boolean)
          .join(' · ') || 'Оновлено зміну',
      occurredAt: shift.endedAt ?? shift.startedAt,
      title,
    });
  }

  private recordBreakdownEvent(
    shift: DriverShift,
    vehicle: HttpVehicle,
    reason: BreakdownReason,
  ) {
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: [
        vehicle.registrationNumber,
        breakdownReasonLabels[reason],
        this.currentActor?.fullName
          ? `Водій: ${this.currentActor.fullName}`
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
      occurredAt: shift.endedAt ?? new Date().toISOString(),
      title: 'Борт переведено в ремонт',
    });
  }

  private createSnapshotShifts(
    vehicles: readonly HttpVehicle[],
    currentShift: HttpShift | null,
    lastShift: HttpShift | null,
  ): DriverShift[] {
    const shifts = new Map<string, DriverShift>();
    if (currentShift) {
      shifts.set(currentShift.id, mapShift(currentShift));
    }
    if (lastShift) {
      shifts.set(lastShift.id, mapShift(lastShift));
    }

    for (const vehicle of vehicles) {
      if (!vehicle.activeShift || shifts.has(vehicle.activeShift.id)) {
        continue;
      }
      shifts.set(vehicle.activeShift.id, {
        driverId: vehicle.assignedDriver?.id ?? `occupied-${vehicle.id}`,
        endedAt: null,
        endedByUserId: null,
        endReason: null,
        id: vehicle.activeShift.id,
        startedAt: vehicle.activeShift.startedAt,
        status: 'active',
        vehicleId: vehicle.id,
      });
    }

    return [...shifts.values()];
  }

  private async ensureRegisteredDevice(): Promise<string> {
    if (this.registeredDeviceId) {
      return this.registeredDeviceId;
    }
    if (this.registerDeviceOperation) {
      return this.registerDeviceOperation;
    }

    this.registerDeviceOperation = (async () => {
      const device = await this.deviceIdentity.getDeviceInfo();
      const response = await this.transport.request<unknown>({
        authenticated: true,
        body: device,
        method: 'POST',
        path: '/api/v1/devices/register',
      });
      if (!isRecord(response)) {
        throw invalidResponse('registered device is invalid.');
      }
      const deviceId = requiredString(response, 'id');
      this.registeredDeviceId = deviceId;
      return deviceId;
    })();

    try {
      return await this.registerDeviceOperation;
    } finally {
      this.registerDeviceOperation = null;
    }
  }

  private async readLastCompletedShift(): Promise<unknown | null> {
    try {
      return await this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: '/api/v1/shifts/my/last-completed',
      });
    } catch (error) {
      if (isApiError(error) && error.kind === 'not_found') {
        return null;
      }
      throw error;
    }
  }

  private ordersNotConnected<TResult>(operation: string): Promise<TResult> {
    return Promise.reject(
      new ApiError({
        code: 'DRIVER_ORDERS_HTTP_NOT_CONNECTED',
        details: { operation },
        kind: 'configuration',
        message: 'Робота з рейсами буде підключена наступним етапом.',
      }),
    );
  }
}
