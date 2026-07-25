import { ApiError } from '@project-fleet/api-client';

/**
 * Administrative vehicle state. It intentionally differs from the smaller
 * driver-facing Vehicle type in @project-fleet/shared: the latter only models
 * what a driver needs to start and run a shift.
 */
export type VehicleStatus = 'available' | 'in_use' | 'maintenance' | 'inactive';

export interface VehicleDriverReference {
  fullName: string;
  id: string;
}

export interface VehicleActiveShiftReference {
  id: string;
  startedAt: string;
}

export interface VehicleDto {
  activeShift: VehicleActiveShiftReference | null;
  assignedDriver: VehicleDriverReference | null;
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
  query?: string;
  status?: VehicleStatus | 'all';
}

export interface VehicleListResult {
  items: VehicleDto[];
}

export interface CreateVehicleInput {
  name: string;
  registrationNumber: string;
}

export interface UpdateVehicleInput {
  expectedVersion: number;
  name?: string;
  registrationNumber?: string;
  status?: VehicleStatus;
}

export interface VehicleMutationOptions {
  idempotencyKey: string;
}

export interface AdminVehiclesService {
  activateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  createVehicle(
    input: CreateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  deactivateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
  getVehicle(vehicleId: string): Promise<VehicleDto>;
  listVehicles(input?: ListVehiclesInput): Promise<VehicleListResult>;
  updateVehicle(
    vehicleId: string,
    input: UpdateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto>;
}

const MOCK_DELAY_MS = 180;

const wait = (delayMs: number) =>
  new Promise<void>((resolve) => {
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

/** Deterministic fixtures for the future administrative "Борти" area. */
export const adminVehicleFixtures: readonly VehicleDto[] = [
  {
    activeShift: null,
    assignedDriver: null,
    createdAt: '2026-06-01T08:00:00.000Z',
    id: 'admin-vehicle-01',
    isActive: true,
    name: 'Борт №1',
    registrationNumber: 'AA 1001 PF',
    status: 'available',
    updatedAt: '2026-07-20T08:00:00.000Z',
    version: 3,
  },
  {
    activeShift: null,
    assignedDriver: { id: 'test-driver-02', fullName: 'Тестовий водій 2' },
    createdAt: '2026-06-02T08:00:00.000Z',
    id: 'admin-vehicle-02',
    isActive: true,
    name: 'Борт №2',
    registrationNumber: 'AA 1002 PF',
    status: 'available',
    updatedAt: '2026-07-20T08:20:00.000Z',
    version: 1,
  },
  {
    activeShift: {
      id: 'test-shift-03',
      startedAt: '2026-07-24T06:30:00.000Z',
    },
    assignedDriver: { id: 'test-driver-03', fullName: 'Тестовий водій 3' },
    createdAt: '2026-06-03T08:00:00.000Z',
    id: 'admin-vehicle-03',
    isActive: true,
    name: 'Борт №3',
    registrationNumber: 'AA 1003 PF',
    status: 'in_use',
    updatedAt: '2026-07-24T06:30:00.000Z',
    version: 7,
  },
  {
    activeShift: null,
    assignedDriver: null,
    createdAt: '2026-06-04T08:00:00.000Z',
    id: 'admin-vehicle-04',
    isActive: true,
    name: 'Сервісний борт',
    registrationNumber: 'AA 1004 PF',
    status: 'maintenance',
    updatedAt: '2026-07-23T11:15:00.000Z',
    version: 4,
  },
  {
    activeShift: null,
    assignedDriver: null,
    createdAt: '2026-06-05T08:00:00.000Z',
    id: 'admin-vehicle-05',
    isActive: false,
    name: 'Резервний борт',
    registrationNumber: 'AA 1005 PF',
    status: 'inactive',
    updatedAt: '2026-07-19T10:10:00.000Z',
    version: 2,
  },
  {
    activeShift: {
      id: 'test-shift-06',
      startedAt: '2026-07-24T07:15:00.000Z',
    },
    assignedDriver: { id: 'test-driver-06', fullName: 'Тестовий водій 6' },
    createdAt: '2026-06-06T08:00:00.000Z',
    id: 'admin-vehicle-06',
    isActive: true,
    name: 'Борт №6',
    registrationNumber: 'AA 1006 PF',
    status: 'in_use',
    updatedAt: '2026-07-24T07:15:00.000Z',
    version: 5,
  },
  {
    activeShift: null,
    assignedDriver: null,
    createdAt: '2026-06-07T08:00:00.000Z',
    id: 'admin-vehicle-07',
    isActive: true,
    name: 'Борт №7',
    registrationNumber: 'AA 1007 PF',
    status: 'available',
    updatedAt: '2026-07-18T12:00:00.000Z',
    version: 6,
  },
  {
    activeShift: null,
    assignedDriver: null,
    createdAt: '2026-06-08T08:00:00.000Z',
    id: 'admin-vehicle-08',
    isActive: true,
    name: 'Технічний борт',
    registrationNumber: 'AA 1008 PF',
    status: 'maintenance',
    updatedAt: '2026-07-22T14:40:00.000Z',
    version: 3,
  },
  {
    activeShift: null,
    assignedDriver: { id: 'test-driver-09', fullName: 'Тестовий водій 9' },
    createdAt: '2026-06-09T08:00:00.000Z',
    id: 'admin-vehicle-09',
    isActive: false,
    name: 'Борт №9',
    registrationNumber: 'AA 1009 PF',
    status: 'inactive',
    updatedAt: '2026-07-17T09:30:00.000Z',
    version: 8,
  },
  {
    activeShift: null,
    assignedDriver: null,
    createdAt: '2026-06-10T08:00:00.000Z',
    id: 'admin-vehicle-10',
    isActive: true,
    name: 'Борт №10',
    registrationNumber: 'AA 1010 PF',
    status: 'available',
    updatedAt: '2026-07-21T16:00:00.000Z',
    version: 1,
  },
];

const normalizeSearchValue = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk-UA');

export const normalizeVehicleName = (value: string) =>
  value.trim().replace(/\s+/g, ' ');

export const normalizeVehicleRegistrationNumber = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLocaleUpperCase('uk-UA');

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
  if (!normalized || normalized.length > 24) {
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
        (status === 'all' || vehicle.status === status) &&
        matchesVehicleQuery(vehicle, input.query ?? ''),
    ),
  ).map(cloneVehicle);
};

interface StoredIdempotencyResult {
  fingerprint: string;
  vehicle: VehicleDto;
}

export interface MockAdminVehiclesServiceOptions {
  delayMs?: number;
  idFactory?: (sequence: number) => string;
  now?: () => string;
  vehicles?: readonly VehicleDto[];
}

/**
 * In-memory service that mirrors the agreed frontend command semantics.
 * It does not define backend rules beyond the documented vehicle invariants.
 */
export class MockAdminVehiclesService implements AdminVehiclesService {
  private readonly delayMs: number;

  private readonly idFactory: (sequence: number) => string;

  private readonly initialVehicles: VehicleDto[];

  private readonly now: () => string;

  private idempotencyRecords = new Map<string, StoredIdempotencyResult>();

  private sequence: number;

  private vehicles: VehicleDto[];

  constructor({
    delayMs = MOCK_DELAY_MS,
    idFactory = (sequence) => `admin-vehicle-created-${sequence}`,
    now = () => new Date().toISOString(),
    vehicles = adminVehicleFixtures,
  }: MockAdminVehiclesServiceOptions = {}) {
    this.delayMs = delayMs;
    this.idFactory = idFactory;
    this.initialVehicles = cloneVehicles(vehicles);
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

  async createVehicle(
    input: CreateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    await wait(this.delayMs);
    const name = assertName(input.name);
    const registrationNumber = assertRegistrationNumber(input.registrationNumber);
    const fingerprint = JSON.stringify({ name, operation: 'create', registrationNumber });
    const replay = this.getIdempotentReplay(options, fingerprint);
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
      expectedVersion: input.expectedVersion,
      name: input.name === undefined ? undefined : assertName(input.name),
      registrationNumber:
        input.registrationNumber === undefined
          ? undefined
          : assertRegistrationNumber(input.registrationNumber),
      status: input.status,
    };
    const fingerprint = JSON.stringify({
      ...normalizedInput,
      operation: 'update',
      vehicleId,
    });
    const replay = this.getIdempotentReplay(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, normalizedInput.expectedVersion);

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

    this.assertStatusUpdateIsConsistent(vehicle, normalizedInput.status);
    const nextVehicle: VehicleDto = {
      ...vehicle,
      name: normalizedInput.name ?? vehicle.name,
      registrationNumber:
        normalizedInput.registrationNumber ?? vehicle.registrationNumber,
      status: normalizedInput.status ?? vehicle.status,
      updatedAt: this.now(),
      version: vehicle.version + 1,
    };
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
    const replay = this.getIdempotentReplay(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
    const nextVehicle: VehicleDto = {
      ...vehicle,
      isActive: true,
      status: 'available',
      updatedAt: this.now(),
      version: vehicle.version + 1,
    };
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
    const replay = this.getIdempotentReplay(options, fingerprint);
    if (replay) {
      return replay;
    }

    const vehicle = this.requireVehicle(vehicleId);
    this.assertCurrentVersion(vehicle, input.expectedVersion);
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
    this.replaceVehicle(nextVehicle);
    return this.storeIdempotentResult(options, fingerprint, nextVehicle);
  }

  /** Test-only reset that restores deterministic fixtures and command state. */
  reset() {
    this.vehicles = cloneVehicles(this.initialVehicles);
    this.idempotencyRecords = new Map();
    this.sequence = this.initialVehicles.length;
  }

  private assertCurrentVersion(vehicle: VehicleDto, expectedVersion: number) {
    if (vehicle.version !== expectedVersion) {
      throw createVersionConflictError(vehicle.version);
    }
  }

  private assertStatusUpdateIsConsistent(
    vehicle: VehicleDto,
    status: VehicleStatus | undefined,
  ) {
    if (!status || status === vehicle.status) {
      return;
    }

    if (status === 'inactive') {
      throw createValidationError(
        'Неактивний статус змінюється окремою дією деактивації.',
        { field: 'status' },
      );
    }

    if (vehicle.activeShift && status !== 'in_use') {
      throw createActiveShiftError(vehicle.id);
    }

    if (!vehicle.activeShift && status === 'in_use') {
      throw createValidationError(
        'Статус «у використанні» потребує активної зміни.',
        { field: 'status' },
      );
    }

    if (!vehicle.isActive) {
      throw new ApiError({
        code: 'VEHICLE_INACTIVE',
        details: { vehicleId: vehicle.id },
        kind: 'conflict',
        message: 'Спочатку активуйте борт.',
        status: 409,
      });
    }
  }

  private getIdempotentReplay(
    options: VehicleMutationOptions,
    fingerprint: string,
  ): VehicleDto | null {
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

    return cloneVehicle(record.vehicle);
  }

  private replaceVehicle(nextVehicle: VehicleDto) {
    const index = this.vehicles.findIndex((vehicle) => vehicle.id === nextVehicle.id);
    this.vehicles[index] = cloneVehicle(nextVehicle);
  }

  private requireVehicle(vehicleId: string) {
    const vehicle = this.vehicles.find((candidate) => candidate.id === vehicleId);
    if (!vehicle) {
      throw createNotFoundError(vehicleId);
    }
    return vehicle;
  }

  private storeIdempotentResult(
    options: VehicleMutationOptions,
    fingerprint: string,
    vehicle: VehicleDto,
  ) {
    const result = cloneVehicle(vehicle);
    this.idempotencyRecords.set(options.idempotencyKey.trim(), {
      fingerprint,
      vehicle: result,
    });
    return cloneVehicle(result);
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

  async createVehicle(
    _input: CreateVehicleInput,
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
}

export const mockAdminVehiclesService = new MockAdminVehiclesService();
