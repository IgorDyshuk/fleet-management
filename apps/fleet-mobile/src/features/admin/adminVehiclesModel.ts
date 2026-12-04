import { ApiError } from '@project-fleet/api-client';
import type { BreakdownReason } from '@project-fleet/shared';

import { formatBreakdownDescription } from '../fleet/breakdownReasons.ts';

/**
 * Administrative vehicle state. It intentionally differs from the smaller
 * driver-facing Vehicle type in @project-fleet/shared: the latter only models
 * what a driver needs to start and run a shift.
 */
export type VehicleStatus = 'available' | 'in_use' | 'maintenance' | 'inactive';

/**
 * Service class is independent from operational status and from Orders. The UI
 * labels the field as "Клас борта"; assignment rules are not defined yet.
 */
export type VehicleServiceClass = 'standard' | 'vip';

export interface VehicleDriverReference {
  fullName: string;
  id: string;
}

export interface VehicleActiveShiftReference {
  id: string;
  startedAt: string;
}

export interface VehicleDto {
  archivedAt?: string | null;
  archivedByUserId?: string | null;
  activeShift: VehicleActiveShiftReference | null;
  assignedDriver: VehicleDriverReference | null;
  serviceClass: VehicleServiceClass;
  createdAt: string;
  id: string;
  isActive: boolean;
  name: string;
  registrationNumber: string;
  status: VehicleStatus;
  updatedAt: string;
  version: number;
}

export interface ListVehiclesInput {
  archiveState?: 'active' | 'archived' | 'all';
  query?: string;
  status?: VehicleStatus | 'all';
}

export interface VehicleListResult {
  items: VehicleDto[];
}

export interface CreateVehicleInput {
  serviceClass: VehicleServiceClass;
  name: string;
  registrationNumber: string;
}

export interface UpdateVehicleInput {
  serviceClass?: VehicleServiceClass;
  expectedVersion: number;
  name?: string;
  registrationNumber?: string;
}

/**
 * A maintenance transition is an atomic command: the reason is stored together
 * with the operational status, rather than relying on a later separate write.
 */
export interface StartVehicleMaintenanceInput {
  comment?: string;
  expectedVersion: number;
  reason: BreakdownReason;
}

export interface AssignVehicleDriverInput {
  assignedDriver: VehicleDriverReference | null;
  expectedVersion: number;
}

export type VehicleShiftHistoryStatus = 'active' | 'completed' | 'force_ended';

export interface VehicleShiftHistoryItem {
  driver: VehicleDriverReference;
  endedAt: string | null;
  id: string;
  startedAt: string;
  status: VehicleShiftHistoryStatus;
}

export type VehicleMaintenanceHistoryStatus = 'completed' | 'open';

export interface VehicleMaintenanceHistoryItem {
  completedAt: string | null;
  description: string;
  id: string;
  startedAt: string;
  status: VehicleMaintenanceHistoryStatus;
}

export type VehicleLifecycleHistoryType = 'activated' | 'deactivated' | 'archived' | 'restored';

export interface VehicleLifecycleHistoryItem {
  createdAt: string;
  description: string;
  id: string;
  type: VehicleLifecycleHistoryType;
}

export interface DeleteVehicleResult {
  deleted: true;
  vehicleId: string;
}

export interface VehicleMutationOptions {
  idempotencyKey: string;
}

export type AdminVehiclesCapability =
  | 'assign_driver'
  | 'create'
  | 'edit'
  | 'lifecycle'
  | 'maintenance';

export interface AdminVehiclesService {
  /**
   * Incremental HTTP integration enables command groups one at a time. Mock
   * services omit this field and retain the full administrative feature set.
   */
  readonly capabilities?: Partial<Record<AdminVehiclesCapability, boolean>>;
  readonly isReadOnly?: boolean;
  archiveVehicle(vehicleId: string, input: { expectedVersion: number }, options: VehicleMutationOptions): Promise<VehicleDto>;
  restoreVehicle(vehicleId: string, input: { expectedVersion: number }, options: VehicleMutationOptions): Promise<VehicleDto>;
  activateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  assignDriver(
    vehicleId: string,
    input: AssignVehicleDriverInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  createVehicle(
    input: CreateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  completeMaintenance(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  deactivateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  deleteVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<DeleteVehicleResult>;
  getVehicle(vehicleId: string): Promise<VehicleDto>;
  listVehicles(input?: ListVehiclesInput): Promise<VehicleListResult>;
  listVehicleMaintenanceHistory(
    vehicleId: string,
  ): Promise<VehicleMaintenanceHistoryItem[]>;
  listVehicleLifecycleHistory(
    vehicleId: string,
  ): Promise<VehicleLifecycleHistoryItem[]>;
  listVehicleShiftHistory(vehicleId: string): Promise<VehicleShiftHistoryItem[]>;
  startMaintenance(
    vehicleId: string,
    input: StartVehicleMaintenanceInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  updateVehicle(
    vehicleId: string,
    input: UpdateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
}

export const canUseAdminVehiclesCapability = (
  service: AdminVehiclesService,
  capability: AdminVehiclesCapability,
) =>
  service.capabilities
    ? service.capabilities[capability] === true
    : !service.isReadOnly;

// Mock data is local in-memory state, so it must not simulate a network delay.
const MOCK_DELAY_MS = 0;

const wait = (delayMs: number) =>
  delayMs <= 0
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        setTimeout(resolve, delayMs);
      });

const cloneDriver = (
  driver: VehicleDriverReference | null,
): VehicleDriverReference | null => (driver ? { ...driver } : null);

const cloneShift = (
  shift: VehicleActiveShiftReference | null,
): VehicleActiveShiftReference | null => (shift ? { ...shift } : null);

export const cloneVehicle = (vehicle: VehicleDto): VehicleDto => ({
  ...vehicle,
  activeShift: cloneShift(vehicle.activeShift),
  assignedDriver: cloneDriver(vehicle.assignedDriver),
});

const cloneVehicles = (vehicles: readonly VehicleDto[]) => vehicles.map(cloneVehicle);

const cloneVehicleShiftHistory = (
  history: readonly VehicleShiftHistoryItem[],
): VehicleShiftHistoryItem[] =>
  history.map((item) => ({ ...item, driver: { ...item.driver } }));

const cloneVehicleMaintenanceHistory = (
  history: readonly VehicleMaintenanceHistoryItem[],
): VehicleMaintenanceHistoryItem[] => history.map((item) => ({ ...item }));

const cloneVehicleLifecycleHistory = (
  history: readonly VehicleLifecycleHistoryItem[],
): VehicleLifecycleHistoryItem[] => history.map((item) => ({ ...item }));

const cloneVehicleShiftHistoryByVehicle = (
  history: Readonly<Record<string, readonly VehicleShiftHistoryItem[]>>,
): Record<string, VehicleShiftHistoryItem[]> =>
  Object.fromEntries(
    Object.entries(history).map(([vehicleId, items]) => [
      vehicleId,
      cloneVehicleShiftHistory(items),
    ]),
  );

const cloneVehicleMaintenanceHistoryByVehicle = (
  history: Readonly<Record<string, readonly VehicleMaintenanceHistoryItem[]>>,
): Record<string, VehicleMaintenanceHistoryItem[]> =>
  Object.fromEntries(
    Object.entries(history).map(([vehicleId, items]) => [
      vehicleId,
      cloneVehicleMaintenanceHistory(items),
    ]),
  );

const cloneVehicleLifecycleHistoryByVehicle = (
  history: Readonly<Record<string, readonly VehicleLifecycleHistoryItem[]>>,
): Record<string, VehicleLifecycleHistoryItem[]> =>
  Object.fromEntries(
    Object.entries(history).map(([vehicleId, items]) => [
      vehicleId,
      cloneVehicleLifecycleHistory(items),
    ]),
  );

const cloneVehicleMutationResult = (
  result: VehicleMutationResult,
): VehicleMutationResult => ('deleted' in result ? { ...result } : cloneVehicle(result));

/** Deterministic fixtures for the future administrative "Борти" area. */
export const adminVehicleFixtures: readonly VehicleDto[] = [
  {
    activeShift: {
      id: 'shift-driver-42',
      startedAt: '2026-07-27T08:00:00.000+03:00',
    },
    assignedDriver: { id: 'admin-worker-driver-1', fullName: 'Олег Петренко' },
    serviceClass: 'standard',
    createdAt: '2026-07-01T08:00:00.000Z',
    id: 'admin-vehicle-01',
    isActive: true,
    name: 'Mercedes-Benz Sprinter',
    registrationNumber: 'AA 1020 ВК',
    status: 'in_use',
    updatedAt: '2026-07-27T08:00:00.000+03:00',
    version: 4,
  },
  {
    activeShift: null,
    assignedDriver: { id: 'admin-worker-driver-3', fullName: 'Катерина Мельник' },
    serviceClass: 'vip',
    createdAt: '2026-07-02T08:00:00.000Z',
    id: 'admin-vehicle-02',
    isActive: true,
    name: 'Cadillac Escalade',
    registrationNumber: 'AA 3344 МР',
    status: 'available',
    updatedAt: '2026-07-27T07:45:00.000+03:00',
    version: 2,
  },
  {
    activeShift: null,
    assignedDriver: null,
    serviceClass: 'standard',
    createdAt: '2026-07-03T08:00:00.000Z',
    id: 'admin-vehicle-03',
    isActive: true,
    name: 'Renault Trafic',
    registrationNumber: 'AA 5566 ОС',
    status: 'available',
    updatedAt: '2026-07-27T07:30:00.000+03:00',
    version: 1,
  },
];

/**
 * Stored independently from VehicleDto so list requests stay compact. The
 * actual server will own these records after the dedicated HTTP stage.
 */
export const adminVehicleShiftHistoryFixtures: Readonly<
  Record<string, readonly VehicleShiftHistoryItem[]>
> = {
  'admin-vehicle-01': [
    {
      driver: { id: 'admin-worker-driver-1', fullName: 'Олег Петренко' },
      endedAt: null,
      id: 'shift-driver-42',
      startedAt: '2026-07-27T08:00:00.000+03:00',
      status: 'active',
    },
  ],
};

export const adminVehicleMaintenanceHistoryFixtures: Readonly<
  Record<string, readonly VehicleMaintenanceHistoryItem[]>
> = {};

export const adminVehicleLifecycleHistoryFixtures: Readonly<
  Record<string, readonly VehicleLifecycleHistoryItem[]>
> = {};

const normalizeSearchValue = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk-UA');

export const normalizeVehicleName = (value: string) =>
  value.trim().replace(/\s+/g, ' ');

const normalizeAlternativeVehicleRegistrationNumber = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('uk-UA')
    .replace(/[^\p{L}\d -]/gu, '')
    .slice(0, 24);

const toVehicleRegistrationCharacters = (value: string) =>
  value.toLocaleUpperCase('uk-UA').replace(/[^\p{L}\d]/gu, '');

/**
 * Formats only a complete current Ukrainian plate layout: AA 1234 AA.
 * Until the whole value matches this pattern, legacy and personalised plates
 * stay as ordinary text without automatic spacing.
 */
export const formatVehicleRegistrationNumberInput = (value: string) => {
  const compact = toVehicleRegistrationCharacters(value);
  const isCompleteModernPlate = /^\p{L}{2}\d{4}\p{L}{2}$/u.test(compact);

  if (!isCompleteModernPlate) {
    return normalizeAlternativeVehicleRegistrationNumber(value);
  }

  const groups = [
    compact.slice(0, 2),
    compact.slice(2, 6),
    compact.slice(6, 8),
  ].filter(Boolean);

  return groups.join(' ');
};

export const normalizeVehicleRegistrationNumber = (value: string) =>
  formatVehicleRegistrationNumberInput(value);

const isModernVehicleRegistrationNumber = (value: string) =>
  /^\p{L}{2} \d{4} \p{L}{2}$/u.test(value);

export const isValidVehicleRegistrationNumber = (value: string) => {
  const compact = toVehicleRegistrationCharacters(value);
  const normalized = normalizeVehicleRegistrationNumber(value);
  const followsModernPrefix = /^\p{L}{2}\d/u.test(compact);

  return (
    isModernVehicleRegistrationNumber(normalized) ||
    (!followsModernPrefix && normalized.length >= 3 && normalized.length <= 24)
  );
};

const isVehicleServiceClass = (value: unknown): value is VehicleServiceClass =>
  value === 'standard' || value === 'vip';

const assertVehicleServiceClass = (serviceClass: VehicleServiceClass) => {
  if (!isVehicleServiceClass(serviceClass)) {
    throw createValidationError('Вкажіть клас борта: standard або vip.', {
      field: 'serviceClass',
    });
  }
  return serviceClass;
};

const assertDriverReference = (driver: VehicleDriverReference | null) => {
  if (driver === null) {
    return null;
  }

  const id = driver.id.trim();
  const fullName = driver.fullName.trim().replace(/\s+/g, ' ');
  if (!id || !fullName || fullName.length > 80) {
    throw createValidationError('Вкажіть коректного водія для борта.', {
      field: 'assignedDriver',
    });
  }
  return { id, fullName };
};

const createValidationError = (message: string, details?: unknown) =>
  new ApiError({
    code: 'VALIDATION_ERROR',
    details,
    kind: 'validation',
    message,
    status: 422,
  });

const createNotFoundError = (vehicleId: string) =>
  new ApiError({
    code: 'VEHICLE_NOT_FOUND',
    details: { vehicleId },
    kind: 'not_found',
    message: 'Борт не знайдено.',
    status: 404,
  });

const createVersionConflictError = (currentVersion: number) =>
  new ApiError({
    code: 'VERSION_CONFLICT',
    details: { currentVersion },
    kind: 'conflict',
    message: 'Дані борта вже змінено. Оновіть сторінку та повторіть дію.',
    status: 409,
  });

const createDuplicateRegistrationError = (registrationNumber: string) =>
  new ApiError({
    code: 'VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS',
    details: { registrationNumber },
    kind: 'conflict',
    message: 'Борт із таким державним номером уже існує.',
    status: 409,
  });

const createActiveShiftError = (vehicleId: string) =>
  new ApiError({
    code: 'VEHICLE_HAS_ACTIVE_SHIFT',
    details: { vehicleId },
    kind: 'conflict',
    message: 'Неможливо деактивувати борт з активною зміною.',
    status: 409,
  });

const assertName = (name: string) => {
  const normalized = normalizeVehicleName(name);
  if (!normalized || normalized.length > 80) {
    throw createValidationError('Вкажіть назву борта до 80 символів.', {
      field: 'name',
    });
  }
  return normalized;
};

const assertRegistrationNumber = (registrationNumber: string) => {
  const normalized = normalizeVehicleRegistrationNumber(registrationNumber);
  if (!isValidVehicleRegistrationNumber(normalized)) {
    throw createValidationError('Вкажіть державний номер борта.', {
      field: 'registrationNumber',
    });
  }
  return normalized;
};

const assertExpectedVersion = (value: number) => {
  if (!Number.isInteger(value) || value < 1) {
    throw createValidationError('Передано некоректну версію борта.', {
      field: 'expectedVersion',
    });
  }
};

const isBreakdownReason = (value: unknown): value is BreakdownReason =>
  value === 'engine' ||
  value === 'wheel' ||
  value === 'accident' ||
  value === 'electrical' ||
  value === 'other';

const normalizeMaintenanceComment = (comment = '') =>
  comment.trim().replace(/\s+/g, ' ');

const assertMaintenanceInput = (input: StartVehicleMaintenanceInput) => {
  assertExpectedVersion(input.expectedVersion);
  if (!isBreakdownReason(input.reason)) {
    throw createValidationError('Оберіть причину несправності.', {
      field: 'reason',
    });
  }

  const comment = normalizeMaintenanceComment(input.comment);
  if (input.reason === 'other' && !comment) {
    throw createValidationError('Коротко опишіть іншу причину несправності.', {
      field: 'comment',
    });
  }

  return { comment, reason: input.reason };
};

const stableSortVehicles = (vehicles: readonly VehicleDto[]) =>
  vehicles
    .map((vehicle, index) => ({ index, vehicle }))
    .sort((left, right) => {
      const comparison = left.vehicle.name.localeCompare(right.vehicle.name, 'uk-UA');
      return comparison || left.index - right.index;
    })
    .map(({ vehicle }) => vehicle);

const matchesVehicleQuery = (vehicle: VehicleDto, query: string) => {
  const normalizedQuery = normalizeSearchValue(query);
  if (!normalizedQuery) {
    return true;
  }

  return [
    vehicle.name,
    vehicle.registrationNumber,
    vehicle.assignedDriver?.fullName ?? '',
  ].some((value) => normalizeSearchValue(value).includes(normalizedQuery));
};

export const filterAdminVehicles = (
  vehicles: readonly VehicleDto[],
  input: ListVehiclesInput = {},
): VehicleDto[] => {
  const status = input.status ?? 'all';
  return stableSortVehicles(
    vehicles.filter(
      (vehicle) =>
        ((input.archiveState ?? 'active') === 'all' || Boolean(vehicle.archivedAt) === (input.archiveState === 'archived')) &&
        (status === 'all' || vehicle.status === status) &&
        matchesVehicleQuery(vehicle, input.query ?? ''),
    ),
  ).map(cloneVehicle);
};

type VehicleMutationResult = DeleteVehicleResult | VehicleDto;

interface StoredIdempotencyResult {
  fingerprint: string;
  result: VehicleMutationResult;
}

export interface MockAdminVehiclesServiceOptions {
  delayMs?: number;
  hooks?: MockAdminVehiclesHooks;
  idFactory?: (sequence: number) => string;
  maintenanceHistory?: Readonly<
    Record<string, readonly VehicleMaintenanceHistoryItem[]>
  >;
  lifecycleHistory?: Readonly<
    Record<string, readonly VehicleLifecycleHistoryItem[]>
  >;
  now?: () => string;
  shiftHistory?: Readonly<Record<string, readonly VehicleShiftHistoryItem[]>>;
  vehicles?: readonly VehicleDto[];
}

/** Mock-only bridge for the composed end-to-end demo scenario. */
export interface MockAdminVehiclesHooks {
  assertCanArchive?: (vehicleId: string) => void;
  assertDriverAvailable?: (userId: string) => void;
  onVehicleChanged?: (vehicle: VehicleDto) => void;
  onVehicleDeleted?: (vehicleId: string) => void;
}

/**
 * In-memory service that mirrors the agreed frontend command semantics.
 * It does not define backend rules beyond the documented vehicle invariants.
 */
export class MockAdminVehiclesService implements AdminVehiclesService {
  private readonly delayMs: number;

  private readonly idFactory: (sequence: number) => string;

  private readonly hooks: MockAdminVehiclesHooks;

  private readonly initialVehicles: VehicleDto[];

  private readonly initialMaintenanceHistory: Record<
    string,
    VehicleMaintenanceHistoryItem[]
  >;

  private readonly initialLifecycleHistory: Record<
    string,
    VehicleLifecycleHistoryItem[]
  >;

  private readonly initialShiftHistory: Record<string, VehicleShiftHistoryItem[]>;

  private readonly now: () => string;

  private idempotencyRecords = new Map<string, StoredIdempotencyResult>();

  private maintenanceHistory: Record<string, VehicleMaintenanceHistoryItem[]>;

  private lifecycleHistory: Record<string, VehicleLifecycleHistoryItem[]>;

  private sequence: number;

  private shiftHistory: Record<string, VehicleShiftHistoryItem[]>;

  private vehicles: VehicleDto[];

  constructor({
    delayMs = MOCK_DELAY_MS,
    hooks = {},
    idFactory = (sequence) => `admin-vehicle-created-${sequence}`,
    lifecycleHistory = adminVehicleLifecycleHistoryFixtures,
    maintenanceHistory = adminVehicleMaintenanceHistoryFixtures,
    now = () => new Date().toISOString(),
    shiftHistory = adminVehicleShiftHistoryFixtures,
    vehicles = adminVehicleFixtures,
  }: MockAdminVehiclesServiceOptions = {}) {
    this.delayMs = delayMs;
    this.hooks = hooks;
    this.idFactory = idFactory;
    this.initialVehicles = cloneVehicles(vehicles);
    this.initialMaintenanceHistory = cloneVehicleMaintenanceHistoryByVehicle(
      maintenanceHistory,
    );
    this.initialLifecycleHistory = cloneVehicleLifecycleHistoryByVehicle(
      lifecycleHistory,
    );
    this.initialShiftHistory = cloneVehicleShiftHistoryByVehicle(shiftHistory);
    this.lifecycleHistory = cloneVehicleLifecycleHistoryByVehicle(
      lifecycleHistory,
    );
    this.maintenanceHistory = cloneVehicleMaintenanceHistoryByVehicle(
      maintenanceHistory,
    );
    this.shiftHistory = cloneVehicleShiftHistoryByVehicle(shiftHistory);
    this.vehicles = cloneVehicles(vehicles);
    this.now = now;
    this.sequence = vehicles.length;
  }

  async listVehicles(input: ListVehiclesInput = {}): Promise<VehicleListResult> {
    await wait(this.delayMs);
    return { items: filterAdminVehicles(this.vehicles, input) };
  }

  async getVehicle(vehicleId: string): Promise<VehicleDto> {
    await wait(this.delayMs);
    return cloneVehicle(this.requireVehicle(vehicleId));
  }

  async listVehicleShiftHistory(
    vehicleId: string,
  ): Promise<VehicleShiftHistoryItem[]> {
    await wait(this.delayMs);
    this.requireVehicle(vehicleId);
    return cloneVehicleShiftHistory(this.shiftHistory[vehicleId] ?? []).sort(
      (left, right) => right.startedAt.localeCompare(left.startedAt),
    );
  }

  async listVehicleMaintenanceHistory(
    vehicleId: string,
  ): Promise<VehicleMaintenanceHistoryItem[]> {
    await wait(this.delayMs);
    this.requireVehicle(vehicleId);
    return cloneVehicleMaintenanceHistory(
      this.maintenanceHistory[vehicleId] ?? [],
    ).sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  }

  async listVehicleLifecycleHistory(
    vehicleId: string,
  ): Promise<VehicleLifecycleHistoryItem[]> {
    await wait(this.delayMs);
    this.requireVehicle(vehicleId);
    return cloneVehicleLifecycleHistory(
      this.lifecycleHistory[vehicleId] ?? [],
    ).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async createVehicle(
    input: CreateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    const serviceClass = assertVehicleServiceClass(input.serviceClass);
    const name = assertName(input.name);
    const registrationNumber = assertRegistrationNumber(input.registrationNumber);
    const fingerprint = JSON.stringify({
      serviceClass,
      name,
      operation: 'create',
      registrationNumber,
    });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) {
      return replay;
    }

    if (
      this.vehicles.some(
        (vehicle) => vehicle.registrationNumber === registrationNumber,
      )
    ) {
      throw createDuplicateRegistrationError(registrationNumber);
    }

    this.sequence += 1;
    const now = this.now();
    const vehicle: VehicleDto = {
      activeShift: null,
      assignedDriver: null,
      serviceClass,
      createdAt: now,
      id: this.idFactory(this.sequence),
      isActive: true,
      name,
      registrationNumber,
      status: 'available',
      updatedAt: now,
      version: 1,
    };
    this.vehicles.push(vehicle);
    this.shiftHistory[vehicle.id] = [];
    this.maintenanceHistory[vehicle.id] = [];
    this.lifecycleHistory[vehicle.id] = [];
    return this.storeIdempotentResult(options, fingerprint, vehicle);
  }

  async updateVehicle(
    vehicleId: string,
    input: UpdateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    assertExpectedVersion(input.expectedVersion);
    const normalizedInput = {
      serviceClass:
        input.serviceClass === undefined
          ? undefined
          : assertVehicleServiceClass(input.serviceClass),
      expectedVersion: input.expectedVersion,
      name: input.name === undefined ? undefined : assertName(input.name),
      registrationNumber:
        input.registrationNumber === undefined
          ? undefined
          : assertRegistrationNumber(input.registrationNumber),
    };
    const fingerprint = JSON.stringify({
      ...normalizedInput,
      operation: 'update',
      vehicleId,
    });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, normalizedInput.expectedVersion);
    if (vehicle.archivedAt) throw new ApiError({ code: 'VEHICLE_ARCHIVED', kind: 'conflict', status: 409, message: 'Спочатку відновіть борт з архіву.' });

    if (
      normalizedInput.registrationNumber &&
      this.vehicles.some(
        (candidate) =>
          candidate.id !== vehicle.id &&
          candidate.registrationNumber === normalizedInput.registrationNumber,
      )
    ) {
      throw createDuplicateRegistrationError(normalizedInput.registrationNumber);
    }

    const updatedAt = this.now();
    const nextVehicle: VehicleDto = {
      ...vehicle,
      serviceClass: normalizedInput.serviceClass ?? vehicle.serviceClass,
      name: normalizedInput.name ?? vehicle.name,
      registrationNumber:
        normalizedInput.registrationNumber ?? vehicle.registrationNumber,
      updatedAt,
      version: vehicle.version + 1,
    };
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  async startMaintenance(
    vehicleId: string,
    input: StartVehicleMaintenanceInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    const maintenanceInput = assertMaintenanceInput(input);
    const fingerprint = JSON.stringify({
      ...maintenanceInput,
      expectedVersion: input.expectedVersion,
      operation: 'start-maintenance',
      vehicleId,
    });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    if (vehicle.archivedAt) throw new ApiError({ code: 'VEHICLE_ARCHIVED', kind: 'conflict', status: 409, message: 'Спочатку відновіть борт з архіву.' });
    if (!vehicle.isActive || vehicle.status === 'inactive') {
      throw this.createInactiveVehicleError(vehicle.id);
    }
    if (vehicle.activeShift || vehicle.status === 'in_use') {
      throw createActiveShiftError(vehicle.id);
    }
    if (vehicle.status === 'maintenance') {
      throw createValidationError('Борт уже перебуває на ремонті.', {
        field: 'status',
      });
    }

    const startedAt = this.now();
    const maintenanceEntry: VehicleMaintenanceHistoryItem = {
      completedAt: null,
      description: formatBreakdownDescription(
        maintenanceInput.reason,
        maintenanceInput.comment,
      ),
      id: `maintenance-${vehicle.id}-${vehicle.version + 1}`,
      startedAt,
      status: 'open',
    };
    const nextVehicle: VehicleDto = {
      ...vehicle,
      status: 'maintenance',
      updatedAt: startedAt,
      version: vehicle.version + 1,
    };

    this.maintenanceHistory[vehicle.id] = [
      maintenanceEntry,
      ...(this.maintenanceHistory[vehicle.id] ?? []),
    ];
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  async completeMaintenance(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    assertExpectedVersion(input.expectedVersion);
    const fingerprint = JSON.stringify({
      expectedVersion: input.expectedVersion,
      operation: 'complete-maintenance',
      vehicleId,
    });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    if (vehicle.archivedAt) throw new ApiError({ code: 'VEHICLE_ARCHIVED', kind: 'conflict', status: 409, message: 'Спочатку відновіть борт з архіву.' });
    if (!vehicle.isActive || vehicle.status === 'inactive') {
      throw this.createInactiveVehicleError(vehicle.id);
    }
    if (vehicle.activeShift || vehicle.status === 'in_use') {
      throw createActiveShiftError(vehicle.id);
    }
    if (vehicle.status !== 'maintenance') {
      throw createValidationError('Борт не перебуває на ремонті.', {
        field: 'status',
      });
    }

    const completedAt = this.now();
    const nextVehicle: VehicleDto = {
      ...vehicle,
      status: 'available',
      updatedAt: completedAt,
      version: vehicle.version + 1,
    };
    this.maintenanceHistory[vehicle.id] = (
      this.maintenanceHistory[vehicle.id] ?? []
    ).map((item) =>
      item.status === 'open'
        ? { ...item, completedAt, status: 'completed' }
        : item,
    );
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  hasAssignedDriver(userId: string) {
    return this.vehicles.some((vehicle) => vehicle.assignedDriver?.id === userId);
  }

  async assignDriver(
    vehicleId: string,
    input: AssignVehicleDriverInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    assertExpectedVersion(input.expectedVersion);
    const assignedDriver = assertDriverReference(input.assignedDriver);
    const fingerprint = JSON.stringify({
      assignedDriver,
      expectedVersion: input.expectedVersion,
      operation: 'assign-driver',
      vehicleId,
    });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    if (vehicle.archivedAt) throw new ApiError({ code: 'VEHICLE_ARCHIVED', kind: 'conflict', status: 409, message: 'Спочатку відновіть борт з архіву.' });
    if (!vehicle.isActive && assignedDriver) {
      throw this.createInactiveVehicleError(vehicle.id);
    }
    if (vehicle.activeShift) {
      throw createActiveShiftError(vehicle.id);
    }

    if (assignedDriver) this.hooks.assertDriverAvailable?.(assignedDriver.id);
    const nextVehicle: VehicleDto = {
      ...vehicle,
      assignedDriver,
      updatedAt: this.now(),
      version: vehicle.version + 1,
    };
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  async archiveVehicle(vehicleId: string, input: { expectedVersion: number }, options: VehicleMutationOptions): Promise<VehicleDto> {
    return this.changeArchiveState(vehicleId, input, options, true);
  }

  async restoreVehicle(vehicleId: string, input: { expectedVersion: number }, options: VehicleMutationOptions): Promise<VehicleDto> {
    return this.changeArchiveState(vehicleId, input, options, false);
  }

  private async changeArchiveState(vehicleId: string, input: { expectedVersion: number }, options: VehicleMutationOptions, archive: boolean): Promise<VehicleDto> {
    await wait(this.delayMs);
    assertExpectedVersion(input.expectedVersion);
    const fingerprint = JSON.stringify({ vehicleId, ...input, operation: archive ? 'archive' : 'restore' });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) return replay;
    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    const fail = (code: string): never => { throw new ApiError({ code, kind: 'conflict', status: 409, message: 'Неможливо змінити архівний стан борта.' }); };
    if (Boolean(vehicle.archivedAt) === archive) fail(archive ? 'VEHICLE_ALREADY_ARCHIVED' : 'VEHICLE_NOT_ARCHIVED');
    if (archive) {
      if (vehicle.activeShift) fail('VEHICLE_HAS_ACTIVE_SHIFT');
      if (vehicle.assignedDriver) fail('VEHICLE_HAS_ASSIGNED_DRIVER');
      if (vehicle.status === 'maintenance' || (this.maintenanceHistory[vehicleId] ?? []).some((item) => item.status === 'open')) fail('VEHICLE_HAS_OPEN_MAINTENANCE');
      this.hooks.assertCanArchive?.(vehicleId);
    }
    const now = this.now();
    const nextVehicle: VehicleDto = { ...vehicle, archivedAt: archive ? now : null, archivedByUserId: archive ? 'mock-admin' : null, isActive: false, status: 'inactive', updatedAt: now, version: vehicle.version + 1 };
    this.addLifecycleHistory(vehicleId, { id: `lifecycle-${vehicleId}-${nextVehicle.version}`, createdAt: now, description: archive ? 'Борт архівовано' : 'Борт відновлено з архіву', type: archive ? 'archived' : 'restored' });
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  async activateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    assertExpectedVersion(input.expectedVersion);
    const fingerprint = JSON.stringify({
      expectedVersion: input.expectedVersion,
      operation: 'activate',
      vehicleId,
    });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    if (vehicle.archivedAt) throw new ApiError({ code: 'VEHICLE_ARCHIVED', kind: 'conflict', status: 409, message: 'Спочатку відновіть борт з архіву.' });
    const nextVehicle: VehicleDto = {
      ...vehicle,
      isActive: true,
      status: 'available',
      updatedAt: this.now(),
      version: vehicle.version + 1,
    };
    this.addLifecycleHistory(nextVehicle.id, {
      createdAt: nextVehicle.updatedAt,
      description: 'Борт повернуто в роботу',
      id: `lifecycle-${nextVehicle.id}-${nextVehicle.version}`,
      type: 'activated',
    });
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  async deactivateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    assertExpectedVersion(input.expectedVersion);
    const fingerprint = JSON.stringify({
      expectedVersion: input.expectedVersion,
      operation: 'deactivate',
      vehicleId,
    });
    const replay = this.getIdempotentReplay<VehicleDto>(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    if (vehicle.archivedAt) throw new ApiError({ code: 'VEHICLE_ARCHIVED', kind: 'conflict', status: 409, message: 'Спочатку відновіть борт з архіву.' });
    if (vehicle.activeShift) {
      throw createActiveShiftError(vehicle.id);
    }

    const nextVehicle: VehicleDto = {
      ...vehicle,
      isActive: false,
      status: 'inactive',
      updatedAt: this.now(),
      version: vehicle.version + 1,
    };
    this.addLifecycleHistory(nextVehicle.id, {
      createdAt: nextVehicle.updatedAt,
      description: 'Борт деактивовано',
      id: `lifecycle-${nextVehicle.id}-${nextVehicle.version}`,
      type: 'deactivated',
    });
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  async deleteVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<DeleteVehicleResult> {
    await wait(this.delayMs);
    assertExpectedVersion(input.expectedVersion);
    const fingerprint = JSON.stringify({
      expectedVersion: input.expectedVersion,
      operation: 'delete',
      vehicleId,
    });
    const replay = this.getIdempotentReplay<DeleteVehicleResult>(
      options,
      fingerprint,
    );
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    if (vehicle.archivedAt) throw new ApiError({ code: 'VEHICLE_ARCHIVED', kind: 'conflict', status: 409, message: 'Спочатку відновіть борт з архіву.' });
    if (vehicle.activeShift) {
      throw createActiveShiftError(vehicle.id);
    }
    if (vehicle.isActive) {
      throw new ApiError({
        code: 'VEHICLE_MUST_BE_INACTIVE_TO_DELETE',
        details: { vehicleId: vehicle.id },
        kind: 'conflict',
        message: 'Перед видаленням деактивуйте борт.',
        status: 409,
      });
    }

    this.vehicles = this.vehicles.filter((candidate) => candidate.id !== vehicle.id);
    delete this.shiftHistory[vehicle.id];
    delete this.maintenanceHistory[vehicle.id];
    delete this.lifecycleHistory[vehicle.id];
    this.hooks.onVehicleDeleted?.(vehicle.id);
    return this.storeIdempotentResult(options, fingerprint, {
      deleted: true,
      vehicleId,
    });
  }

  /** Test-only reset that restores deterministic fixtures and command state. */
  reset() {
    this.vehicles = cloneVehicles(this.initialVehicles);
    this.maintenanceHistory = cloneVehicleMaintenanceHistoryByVehicle(
      this.initialMaintenanceHistory,
    );
    this.lifecycleHistory = cloneVehicleLifecycleHistoryByVehicle(
      this.initialLifecycleHistory,
    );
    this.shiftHistory = cloneVehicleShiftHistoryByVehicle(this.initialShiftHistory);
    this.idempotencyRecords = new Map();
    this.sequence = this.initialVehicles.length;
  }

  /** Internal scenario command emitted after a driver starts a shift. */
  synchronizeDriverShiftStarted(
    vehicleId: string,
    shift: VehicleActiveShiftReference,
    driver: VehicleDriverReference,
  ) {
    const vehicle = this.requireVehicle(vehicleId);
    const nextVehicle: VehicleDto = {
      ...vehicle,
      activeShift: cloneShift(shift),
      assignedDriver: cloneDriver(driver),
      status: 'in_use',
      updatedAt: shift.startedAt,
      version: vehicle.version + 1,
    };
    this.shiftHistory[vehicleId] = [
      {
        driver: { ...driver },
        endedAt: null,
        id: shift.id,
        startedAt: shift.startedAt,
        status: 'active',
      },
      ...(this.shiftHistory[vehicleId] ?? []).filter((item) => item.id !== shift.id),
    ];
    this.replaceVehicle(nextVehicle);
    return cloneVehicle(nextVehicle);
  }

  /** Internal scenario command emitted after a driver or administrator ends a shift. */
  synchronizeDriverShiftEnded(
    vehicleId: string,
    shift: VehicleActiveShiftReference,
    endedAt: string,
  ) {
    const vehicle = this.requireVehicle(vehicleId);
    const nextVehicle: VehicleDto = {
      ...vehicle,
      activeShift: null,
      assignedDriver: null,
      status: vehicle.isActive ? 'available' : 'inactive',
      updatedAt: endedAt,
      version: vehicle.version + 1,
    };
    this.shiftHistory[vehicleId] = (this.shiftHistory[vehicleId] ?? []).map(
      (item) =>
        item.id === shift.id
          ? { ...item, endedAt, status: 'completed' }
          : item,
    );
    this.replaceVehicle(nextVehicle);
    return cloneVehicle(nextVehicle);
  }

  /** Internal scenario command emitted when a driver reports a breakdown. */
  synchronizeDriverBreakdown(
    vehicleId: string,
    shift: VehicleActiveShiftReference,
    input: Pick<StartVehicleMaintenanceInput, 'reason' | 'comment'>,
    endedAt: string,
  ) {
    const vehicle = this.requireVehicle(vehicleId);
    const nextVehicle: VehicleDto = {
      ...vehicle,
      activeShift: null,
      assignedDriver: null,
      status: 'maintenance',
      updatedAt: endedAt,
      version: vehicle.version + 1,
    };
    this.shiftHistory[vehicleId] = (this.shiftHistory[vehicleId] ?? []).map(
      (item) =>
        item.id === shift.id
          ? { ...item, endedAt, status: 'force_ended' }
          : item,
    );
    this.maintenanceHistory[vehicleId] = [
      {
        completedAt: null,
        description: formatBreakdownDescription(input.reason, input.comment),
        id: `maintenance-${vehicleId}-${nextVehicle.version}`,
        startedAt: endedAt,
        status: 'open',
      },
      ...(this.maintenanceHistory[vehicleId] ?? []),
    ];
    this.replaceVehicle(nextVehicle);
    return cloneVehicle(nextVehicle);
  }

  private assertCurrentVersion(vehicle: VehicleDto, expectedVersion: number) {
    if (vehicle.version !== expectedVersion) {
      throw createVersionConflictError(vehicle.version);
    }
  }

  private createInactiveVehicleError(vehicleId: string) {
    return new ApiError({
      code: 'VEHICLE_INACTIVE',
      details: { vehicleId },
      kind: 'conflict',
      message: 'Спочатку активуйте борт.',
      status: 409,
    });
  }

  private addLifecycleHistory(
    vehicleId: string,
    item: VehicleLifecycleHistoryItem,
  ) {
    this.lifecycleHistory[vehicleId] = [
      { ...item },
      ...(this.lifecycleHistory[vehicleId] ?? []),
    ];
  }

  private getIdempotentReplay<T extends VehicleMutationResult>(
    options: VehicleMutationOptions,
    fingerprint: string,
  ): T | null {
    const key = options.idempotencyKey.trim();
    if (!key) {
      throw createValidationError('Для команди потрібен Idempotency-Key.', {
        field: 'idempotencyKey',
      });
    }

    const record = this.idempotencyRecords.get(key);
    if (!record) {
      return null;
    }

    if (record.fingerprint !== fingerprint) {
      throw createValidationError(
        'Цей Idempotency-Key уже використано для іншої команди.',
        { field: 'idempotencyKey' },
      );
    }

    return cloneVehicleMutationResult(record.result) as T;
  }

  private replaceVehicle(nextVehicle: VehicleDto) {
    const index = this.vehicles.findIndex((vehicle) => vehicle.id === nextVehicle.id);
    this.vehicles[index] = cloneVehicle(nextVehicle);
    this.hooks.onVehicleChanged?.(cloneVehicle(nextVehicle));
  }

  private requireVehicle(vehicleId: string) {
    const vehicle = this.vehicles.find((candidate) => candidate.id === vehicleId);
    if (!vehicle) {
      throw createNotFoundError(vehicleId);
    }
    return vehicle;
  }

  private storeIdempotentResult<T extends VehicleMutationResult>(
    options: VehicleMutationOptions,
    fingerprint: string,
    result: T,
  ): T {
    const clonedResult = cloneVehicleMutationResult(result);
    this.idempotencyRecords.set(options.idempotencyKey.trim(), {
      fingerprint,
      result: clonedResult,
    });
    return cloneVehicleMutationResult(clonedResult) as T;
  }
}

/**
 * Explicitly prevents a future screen from presenting mock data as HTTP data.
 * A real HTTP adapter will replace this service in the next integration stage.
 */
export class UnsupportedAdminVehiclesService implements AdminVehiclesService {
  readonly isReadOnly = true;

  private fail(): never {
    throw new ApiError({
      code: 'ADMIN_VEHICLES_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію розділу «Борти» ще не підключено.',
    });
  }

  async listVehicles(_input?: ListVehiclesInput): Promise<VehicleListResult> {
    return this.fail();
  }

  async getVehicle(_vehicleId: string): Promise<VehicleDto> {
    return this.fail();
  }

  async listVehicleShiftHistory(
    _vehicleId: string,
  ): Promise<VehicleShiftHistoryItem[]> {
    return this.fail();
  }

  async listVehicleMaintenanceHistory(
    _vehicleId: string,
  ): Promise<VehicleMaintenanceHistoryItem[]> {
    return this.fail();
  }

  async listVehicleLifecycleHistory(
    _vehicleId: string,
  ): Promise<VehicleLifecycleHistoryItem[]> {
    return this.fail();
  }

  async createVehicle(
    _input: CreateVehicleInput,
    _options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    return this.fail();
  }

  async assignDriver(
    _vehicleId: string,
    _input: AssignVehicleDriverInput,
    _options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    return this.fail();
  }

  async updateVehicle(
    _vehicleId: string,
    _input: UpdateVehicleInput,
    _options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    return this.fail();
  }

  async startMaintenance(
    _vehicleId: string,
    _input: StartVehicleMaintenanceInput,
    _options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    return this.fail();
  }

  async completeMaintenance(
    _vehicleId: string,
    _input: { expectedVersion: number },
    _options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    return this.fail();
  }

  async archiveVehicle(_vehicleId: string, _input: { expectedVersion: number }, _options: VehicleMutationOptions): Promise<VehicleDto> { return this.fail(); }
  async restoreVehicle(_vehicleId: string, _input: { expectedVersion: number }, _options: VehicleMutationOptions): Promise<VehicleDto> { return this.fail(); }
  async activateVehicle(
    _vehicleId: string,
    _input: { expectedVersion: number },
    _options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    return this.fail();
  }

  async deactivateVehicle(
    _vehicleId: string,
    _input: { expectedVersion: number },
    _options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    return this.fail();
  }

  async deleteVehicle(
    _vehicleId: string,
    _input: { expectedVersion: number },
    _options: VehicleMutationOptions,
  ): Promise<DeleteVehicleResult> {
    return this.fail();
  }
}

export const mockAdminVehiclesService = new MockAdminVehiclesService();
