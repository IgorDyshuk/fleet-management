import {
  ApiError,
  isApiError,
  type ApiTransport,
  type DeviceIdentity,
  type DriverBootstrapState,
  type DriverService,
  type SessionStorage,
  type RealtimeResource,
} from '@project-fleet/api-client';
import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  DriverTripStatus,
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

type HttpDriverAssignment = {
  confirmationExpiresAt: string | null;
  id: string;
  vehicleId: string;
};

type HttpDriverTripIdentity = {
  id: string;
  status: string | null;
  version: number;
};

type HttpDriverOrder = {
  activeAssignment: HttpDriverAssignment | null;
  customerName: string | null;
  customerPhone: string | null;
  driverTrip: HttpDriverTripIdentity | null;
  destinationAddress: string;
  dispatcherComment: string | null;
  id: string;
  operationName: string;
  pickupAddress: string;
  priority: 'urgent' | 'planned';
  publicNumber: string;
  scheduledAt: string;
  scheduledEndAt: string;
  serviceClass: 'standard' | 'vip';
  tripStage: string | null;
  version: number;
  workflowStatus: string;
};

const supportedDriverWorkflowStatuses = new Set([
  'queue',
  'not_started',
  'pending_driver',
  'assigned',
  'departed_to_pickup',
  'arrived_pickup',
  'departed_to_destination',
  'completed',
  'rejected',
  'reassignment',
  'cancelled',
]);

const readDriverOrder = (input: unknown): HttpDriverOrder => {
  if (!isRecord(input)) {
    throw invalidResponse('driver order is missing or invalid.');
  }

  const priority = requiredString(input, 'priority');
  if (priority !== 'urgent' && priority !== 'planned') {
    throw invalidResponse('driver order.priority is unsupported.');
  }
  const serviceClass = requiredString(input, 'serviceClass');
  if (serviceClass !== 'standard' && serviceClass !== 'vip') {
    throw invalidResponse('driver order.serviceClass is unsupported.');
  }
  const workflowStatus = requiredString(input, 'workflowStatus');
  if (!supportedDriverWorkflowStatuses.has(workflowStatus)) {
    throw invalidResponse('driver order.workflowStatus is unsupported.');
  }
  if (!isRecord(input.operationType)) {
    throw invalidResponse('driver order.operationType is invalid.');
  }

  // The driver contract names this projection `activeAssignment`, while some
  // current server reads preserve the shared management alias `assignment`
  // once a trip is already in progress. Both describe the same active board;
  // accepting the alias keeps the running trip in the driver's plan.
  const assignment = input.activeAssignment ?? input.assignment;
  const activeAssignment = assignment === null || assignment === undefined
    ? null
    : isRecord(assignment)
      ? {
          confirmationExpiresAt: nullableString(assignment, 'confirmationExpiresAt'),
          id: requiredString(assignment, 'id'),
          vehicleId: requiredString(assignment, 'vehicleId'),
        }
      : (() => {
          throw invalidResponse('driver order.activeAssignment is invalid.');
        })();
  const explicitTrip = isRecord(input.driverTrip)
    ? input.driverTrip
    : isRecord(input.trip)
      ? input.trip
      : null;
  const tripId = explicitTrip?.id ?? input.driverTripId;
  const tripVersion = explicitTrip?.version ?? input.driverTripVersion;
  const driverTrip = tripId === null || tripId === undefined || tripVersion === null || tripVersion === undefined
    ? null
    : typeof tripId === 'string' && typeof tripVersion === 'number' && Number.isInteger(tripVersion) && tripVersion > 0
      ? {
          id: tripId,
          status: isRecord(explicitTrip)
            ? nullableString(explicitTrip, 'status')
            : null,
          version: tripVersion,
        }
      : (() => {
          throw invalidResponse('driver order.driverTrip is invalid.');
        })();

  return {
    activeAssignment,
    customerName: nullableString(input, 'customerName'),
    customerPhone: nullableString(input, 'customerPhone'),
    driverTrip,
    destinationAddress: requiredString(input, 'destinationAddress'),
    dispatcherComment: nullableString(input, 'dispatcherComment'),
    id: requiredString(input, 'id'),
    operationName: requiredString(input.operationType, 'name'),
    pickupAddress: requiredString(input, 'pickupAddress'),
    priority,
    publicNumber: requiredString(input, 'publicNumber'),
    scheduledAt: requiredString(input, 'scheduledAt'),
    scheduledEndAt: requiredString(input, 'scheduledEndAt'),
    serviceClass,
    tripStage: nullableString(input, 'tripStage'),
    version: requiredInteger(input, 'version'),
    workflowStatus,
  };
};

/**
 * Driver-trip commands return `{ order, driverTrip }`, whereas the read
 * projection is the order itself. Keep command parsing here so the app always
 * adopts the current DriverTrip version returned by the server.
 */
const readDriverTripCommandOrder = (input: unknown): HttpDriverOrder => {
  if (!isRecord(input) || !isRecord(input.order)) {
    throw invalidResponse('driver trip command result is missing order.');
  }

  const order = input.order;
  if (!isRecord(input.driverTrip)) {
    return readDriverOrder(order);
  }

  return readDriverOrder({
    ...order,
    driverTrip: input.driverTrip,
  });
};

const toDriverTripStatus = (order: HttpDriverOrder): DriverTripStatus => {
  // DriverTrip is the command aggregate. Its status is authoritative when the
  // order read-model is a moment behind after a command, otherwise the UI can
  // offer an already completed transition to the driver.
  const stage = order.driverTrip?.status ?? order.tripStage ?? order.workflowStatus;
  switch (stage) {
    case 'accepted':
    case 'not_started':
      return 'assigned';
    case 'pending_driver':
    case 'assigned':
    case 'departed_to_pickup':
    case 'arrived_pickup':
    case 'departed_to_destination':
    case 'completed':
    case 'rejected':
    case 'reassignment':
    case 'cancelled':
      return stage;
    default:
      throw invalidResponse('driver order.tripStage is unsupported.');
  }
};

const mapDriverTrip = (order: HttpDriverOrder): DriverTrip => ({
  assignmentId: order.activeAssignment?.id ?? null,
  completedAt: order.workflowStatus === 'completed' ? order.scheduledEndAt : null,
  confirmationExpiresAt: order.activeAssignment?.confirmationExpiresAt ?? null,
  customerName: order.customerName ?? 'Клієнт',
  customerPhone: order.customerPhone ?? '',
  destinationAddress: order.destinationAddress,
  dispatcherComment: order.dispatcherComment ?? '',
  // Until the backend provides DriverTrip identity in the read projection,
  // order id keeps cards stable but must never be used as a mutation target.
  id: order.driverTrip?.id ?? order.id,
  operationName: order.operationName,
  orderId: order.id,
  orderNumber: order.publicNumber,
  pickupAddress: order.pickupAddress,
  priority: order.priority,
  rejectionComment: null,
  rejectionReason: null,
  scheduledAt: order.scheduledAt,
  scheduledEndAt: order.scheduledEndAt,
  serviceClass: order.serviceClass,
  status: toDriverTripStatus(order),
  vehicleId: order.activeAssignment?.vehicleId ?? '',
});

const nextTripStage: Partial<Record<DriverTripStatus, DriverTripStatus>> = {
  assigned: 'departed_to_pickup',
  arrived_pickup: 'departed_to_destination',
  departed_to_destination: 'completed',
  departed_to_pickup: 'arrived_pickup',
};

const toDriverRejectionBody = (
  reason: UrgentRejectionReason,
  comment?: string,
) => {
  const prefixes: Partial<Record<UrgentRejectionReason, string>> = {
    cannot_complete: 'Не можу виконати рейс',
    driver_unavailable: 'Не можу виконати зараз',
    order_conditions_mismatch: 'Умови замовлення не підходять',
    timeout: 'Час на відповідь минув',
    vehicle_problem: 'Проблема з бортом',
  };
  const driverReason = reason === 'cannot_arrive_on_time'
    ? 'cannot_arrive_on_time'
    : reason === 'order_conditions_mismatch'
      ? 'order_conditions_mismatch'
      : reason === 'driver_unavailable'
        ? 'driver_unavailable'
        : 'other';
  const message = [prefixes[reason], comment?.trim()]
    .filter((value): value is string => Boolean(value))
    .join('. ');
  return {
    ...(message ? { comment: message } : {}),
    reason: driverReason,
  };
};

/** HTTP adapter for the role-safe driver workspace. */
export class HttpMobileDriverService implements DriverService {
  /**
   * This adapter bootstraps the driver workspace only. Logist screens receive
   * their operational data through the dedicated orders/candidates HTTP API.
   */
  readonly bootstrapRoles = ['driver'] as const;

  /** Keeps the active driver's plan fresh after logist cancels or assigns a vehicle. */
  readonly pollingIntervalMs = 2_000;

  private readonly deviceIdentity: DeviceIdentity;

  private readonly transport: ApiTransport;

  private readonly recentEventsJournal: AdminRecentEventsJournal | null;

  private readonly sessionStorage: SessionStorage | null;

  private currentActor: FleetUser | null = null;

  private currentShift: HttpShift | null = null;

  private knownVehicles = new Map<string, HttpVehicle>();

  private knownTrips = new Map<string, HttpDriverOrder>();

  private registeredDeviceId: string | null = null;

  private registerDeviceOperation: Promise<string> | null = null;

  constructor(
    transport: ApiTransport,
    deviceIdentity: DeviceIdentity,
    recentEventsJournal: AdminRecentEventsJournal | null = null,
    sessionStorage: SessionStorage | null = null,
  ) {
    this.transport = transport;
    this.deviceIdentity = deviceIdentity;
    this.recentEventsJournal = recentEventsJournal;
    this.sessionStorage = sessionStorage;
  }

  private readonly bootstrapResourceVersions = new WeakMap<DriverBootstrapState, readonly RealtimeResource[]>();

  getBootstrapResourceVersions(snapshot: DriverBootstrapState): readonly RealtimeResource[] {
    return this.bootstrapResourceVersions.get(snapshot) ?? [];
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

    this.currentShift = currentShift;
    const resources: RealtimeResource[] = httpVehicles.map(vehicle => ({ kind: 'vehicle', id: vehicle.id, version: vehicle.version }));
    for (const shift of [currentShift, lastShift]) {
      if (shift) resources.push({ kind: 'shift', id: shift.id, version: shift.version });
    }
    if (isRecord(currentUser) && typeof currentUser.version === 'number' && Number.isSafeInteger(currentUser.version) && currentUser.version > 0) {
      resources.push({ kind: 'user', id: actor.id, version: currentUser.version });
    }
    const trips = currentShift
      ? await this.readDriverTrips(currentShift, resources)
      : [];

    const snapshot = {
      shifts,
      trips,
      users,
      vehicles: httpVehicles.map(mapVehicle),
    };
    this.bootstrapResourceVersions.set(snapshot, resources);
    return snapshot;
  }

  /** Re-read the authoritative plan while keeping an unchanged shift and vehicle snapshot. */
  async refreshOrderSnapshot(previous: DriverBootstrapState): Promise<DriverBootstrapState | null> {
    const shift = this.currentShift;
    const actor = this.currentActor;
    if (!shift || !actor || !previous.shifts.some(item => item.id === shift.id
      && item.status === 'active' && item.driverId === actor.id && item.vehicleId === shift.vehicleId)) return null;
    const isCurrent = () => this.currentShift === shift && this.currentActor === actor;
    const resources: RealtimeResource[] = this.getBootstrapResourceVersions(previous)
      .filter(resource => !['order', 'driver_trip', 'trip', 'assignment'].includes(resource.kind));
    const trips = await this.readDriverTrips(shift, resources, isCurrent);
    if (!isCurrent()) return null;
    const snapshot = { ...previous, trips };
    this.bootstrapResourceVersions.set(snapshot, resources);
    return snapshot;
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

  async acceptUrgentTrip(tripId: string): Promise<DriverTrip> {
    const trip = this.requireKnownTrip(tripId);
    const driverTrip = this.requireDriverTripIdentity(trip);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: driverTrip.version },
      idempotencyKey: createIdempotencyKey('accept-trip'),
      method: 'POST',
      path: `/api/v1/driver/trips/${encodeURIComponent(driverTrip.id)}/accept`,
    });
    return this.replaceKnownTrip(readDriverTripCommandOrder(response), driverTrip);
  }

  async rejectUrgentTrip(
    tripId: string,
    reason: UrgentRejectionReason,
    _comment?: string,
  ): Promise<DriverTrip> {
    const trip = this.requireKnownTrip(tripId);
    const driverTrip = this.requireDriverTripIdentity(trip);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        expectedVersion: driverTrip.version,
        ...toDriverRejectionBody(reason, _comment),
      },
      idempotencyKey: createIdempotencyKey('reject-trip'),
      method: 'POST',
      path: `/api/v1/driver/trips/${encodeURIComponent(driverTrip.id)}/reject`,
    });
    // A rejection returns a compact result rather than DriverOrder. The
    // provider reloads the authoritative plan immediately after this command.
    if (!isRecord(response)) {
      throw invalidResponse('reject trip response is invalid.');
    }
    return {
      ...mapDriverTrip(trip),
      status: 'rejected',
    };
  }

  async reportUrgentTripVehicleProblem(
    tripId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift> {
    const trip = this.requireKnownTrip(tripId);
    const driverTrip = this.requireDriverTripIdentity(trip);
    const currentShift = this.currentShift;
    if (!currentShift || currentShift.vehicleId !== trip.activeAssignment?.vehicleId) {
      throw new ApiError({
        code: 'ACTIVE_SHIFT_NOT_FOUND',
        kind: 'conflict',
        message: 'Активну зміну для цього борта не знайдено.',
        status: 409,
      });
    }

    // A pending urgent offer belongs to DriverTrip. Its breakdown command is
    // atomic on the server: it rejects the offer, repairs the board and ends
    // the active shift in one operation. Do not use the generic vehicle
    // endpoint here: it does not carry the pending trip identity/version.
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        comment: getBreakdownRequestComment(reason, comment),
        expectedVersion: driverTrip.version,
        reasonCode: reason,
      },
      idempotencyKey: createIdempotencyKey('urgent-trip-vehicle-problem'),
      method: 'POST',
      path: `/api/v1/driver/trips/${encodeURIComponent(driverTrip.id)}/vehicle-problem`,
    });
    if (!isRecord(response)) {
      throw invalidResponse('urgent vehicle problem response is invalid.');
    }

    // The command result is scoped to DriverTrip, not to the shift. The
    // provider immediately reloads the canonical snapshot; this return value
    // only keeps its offline reconciliation path consistent until that read.
    return {
      ...mapShift(currentShift),
      endedAt: new Date().toISOString(),
      endedByUserId: this.currentActor?.id ?? null,
      endReason: 'breakdown',
      status: 'completed',
    };
  }

  async advanceTrip(tripId: string): Promise<DriverTrip> {
    const trip = this.requireKnownTrip(tripId);
    const driverTrip = this.requireDriverTripIdentity(trip);
    const targetStatus = nextTripStage[toDriverTripStatus(trip)];
    if (!targetStatus) {
      throw new ApiError({
        code: 'ORDER_TRANSITION_NOT_ALLOWED',
        kind: 'conflict',
        message: 'Для поточного стану рейсу немає наступної дії.',
        status: 409,
      });
    }
    try {
      const response = await this.sendTripTransition(driverTrip, targetStatus);
      return this.replaceKnownTrip(readDriverTripCommandOrder(response), driverTrip);
    } catch (error) {
      // A logist reassignment creates a new DriverTrip. The driver screen can
      // still hold the superseded trip for the short polling interval, so
      // recover the fresh attempt once instead of sending its old id again.
      // Do not retry a changed version of the same trip: the original command
      // may already have succeeded and a second transition would skip a stage.
      const refreshedOrder = await this.refreshTripForOrder(trip.id).catch(
        () => null,
      );
      const refreshedTrip = refreshedOrder?.driverTrip;
      if (!refreshedTrip || refreshedTrip.id === driverTrip.id) {
        throw error;
      }

      const refreshedTarget = nextTripStage[toDriverTripStatus(refreshedOrder)];
      if (!refreshedTarget) {
        throw error;
      }

      const response = await this.sendTripTransition(refreshedTrip, refreshedTarget);
      return this.replaceKnownTrip(readDriverTripCommandOrder(response), refreshedTrip);
    }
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
          reasonCode: reason,
        },
        idempotencyKey,
        method: 'POST',
        path: `/api/v1/vehicles/${encodeURIComponent(shift.vehicleId)}/breakdown`,
      });

      // The live endpoint returns a compact command result rather than the
      // completed Shift object.  Verify its invariant fields, then read the
      // authoritative shift once.  In particular, `wheel` is the documented
      // enum value; the older `tire` alias is rejected with HTTP 400.
      if (
        !isRecord(response) ||
        response.shiftId !== shift.id ||
        response.shiftStatus !== 'completed' ||
        response.vehicleOperationalStatus !== 'repair' ||
        !isRecord(response.vehicle)
      ) {
        throw invalidResponse('breakdown response is invalid.');
      }

      const completedShift = mapShift(
        readShift(
          await this.transport.request<unknown>({
            authenticated: true,
            method: 'GET',
            path: `/api/v1/shifts/${encodeURIComponent(shift.id)}`,
          }),
        ),
      );
      if (completedShift.status !== 'completed' || completedShift.endedAt === null) {
        throw invalidResponse('breakdown did not complete the active shift.');
      }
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

  private async readDriverTrips(currentShift: HttpShift, resources?: RealtimeResource[], isCurrent?: () => boolean): Promise<DriverTrip[]> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/orders',
    });
    if (!Array.isArray(response)) {
      throw invalidResponse('driver orders list is missing or invalid.');
    }

    const orders = response.map(readDriverOrder);
    const remember = (order: HttpDriverOrder) => {
      if (!resources) return;
      resources.push({ kind: 'order', id: order.id, version: order.version });
      if (order.driverTrip) resources.push({ kind: 'driver_trip', id: order.driverTrip.id, version: order.driverTrip.version });
    };
    for (const order of orders) remember(order);
    const visibleOrders = orders.filter((order) => order.activeAssignment?.vehicleId === currentShift.vehicleId);
    // Some deployed server versions omit DriverTripSummary from the list after
    // a fresh login despite publishing it as part of DriverOrder. Re-read only
    // those affected orders: mutations still use DriverTrip id/version, never
    // the order id.
    const hydratedOrders = await Promise.all(
      visibleOrders.map((order) => this.hydrateDriverTripIdentity(order)),
    );
    for (const order of hydratedOrders) remember(order);
    const currentOrders = hydratedOrders.filter(
      (order) => order.activeAssignment?.vehicleId === currentShift.vehicleId,
    );
    if (isCurrent && !isCurrent()) throw new Error('Driver shift changed during plan refresh.');
    this.knownTrips = new Map(
      currentOrders.map((order) => [order.driverTrip?.id ?? order.id, order]),
    );
    return currentOrders.map(mapDriverTrip);
  }

  private async refreshTripForOrder(orderId: string): Promise<HttpDriverOrder | null> {
    if (!this.currentShift) {
      return null;
    }

    await this.readDriverTrips(this.currentShift);
    return (
      [...this.knownTrips.values()].find((order) => order.id === orderId) ?? null
    );
  }

  private sendTripTransition(
    driverTrip: HttpDriverTripIdentity,
    stage: DriverTripStatus,
  ) {
    return this.transport.request<unknown>({
      authenticated: true,
      body: {
        expectedVersion: driverTrip.version,
        occurredAt: new Date().toISOString(),
        stage,
      },
      idempotencyKey: createIdempotencyKey('advance-trip'),
      method: 'POST',
      path: `/api/v1/driver/trips/${encodeURIComponent(driverTrip.id)}/transition`,
    });
  }

  private async hydrateDriverTripIdentity(
    order: HttpDriverOrder,
  ): Promise<HttpDriverOrder> {
    if (order.driverTrip) {
      return order;
    }

    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/orders/${encodeURIComponent(order.id)}`,
    });
    const detailedOrder = readDriverOrder(response);
    if (detailedOrder.id !== order.id) {
      throw invalidResponse('driver order detail does not match the requested order.');
    }

    return detailedOrder;
  }

  private requireKnownTrip(tripId: string): HttpDriverOrder {
    const trip = this.knownTrips.get(tripId);
    if (!trip || trip.activeAssignment?.vehicleId !== this.currentShift?.vehicleId) {
      throw new ApiError({
        code: 'ORDER_NOT_ASSIGNED_TO_DRIVER',
        kind: 'forbidden',
        message: 'Рейс не належить активному борту водія.',
        status: 403,
      });
    }
    return trip;
  }

  private requireDriverTripIdentity(order: HttpDriverOrder): HttpDriverTripIdentity {
    if (order.driverTrip) {
      return order.driverTrip;
    }
    throw new ApiError({
      code: 'DRIVER_TRIP_PROJECTION_INCOMPLETE',
      kind: 'configuration',
      message: 'Сервер не передав ідентифікатор рейсу для оновлення статусу.',
    });
  }

  private replaceKnownTrip(
    order: HttpDriverOrder,
    previousTrip: HttpDriverTripIdentity,
  ): DriverTrip {
    if (order.activeAssignment?.vehicleId !== this.currentShift?.vehicleId) {
      throw invalidResponse('updated driver order is not assigned to the active vehicle.');
    }
    const updatedTrip = order.driverTrip ?? previousTrip;
    const updatedOrder = { ...order, driverTrip: updatedTrip };
    this.knownTrips.set(updatedTrip.id, updatedOrder);
    return mapDriverTrip(updatedOrder);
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
      // Login already registers the installation and returns the device id.
      // Reuse it for shift commands: /devices/register now owns the optional
      // push lifecycle and requires an Expo token, which must never block a
      // driver from starting a shift.
      const sessionDeviceId = (await this.sessionStorage?.load())?.registeredDeviceId;
      if (sessionDeviceId) {
        this.registeredDeviceId = sessionDeviceId;
        return sessionDeviceId;
      }

      // Kept only for direct adapters and legacy environments that do not
      // provide session storage. The HTTP application always receives the
      // device id from the login response above.
      if (this.sessionStorage) {
        throw new ApiError({
          code: 'DEVICE_SESSION_RELOGIN_REQUIRED',
          details: {},
          kind: 'configuration',
          message: 'Щоб розпочати зміну, вийдіть з акаунта та увійдіть ще раз.',
        });
      }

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

}
