import { ApiError, type ApiTransport } from '@project-fleet/api-client';

import { getBreakdownRequestComment } from '../../features/fleet/breakdownReasons.ts';
import {
  filterAdminVehicles,
  type AdminVehiclesCapability,
  type AdminVehiclesService,
  type AssignVehicleDriverInput,
  type CreateVehicleInput,
  type DeleteVehicleResult,
  type ListVehiclesInput,
  type VehicleLifecycleHistoryItem,
  type StartVehicleMaintenanceInput,
  type UpdateVehicleInput,
  type VehicleDto,
  type VehicleMaintenanceHistoryItem,
  type VehicleMutationOptions,
  type VehicleServiceClass,
  type VehicleShiftHistoryItem,
  type VehicleStatus,
} from '../../features/admin/adminVehiclesModel.ts';
import {
  type AdminRecentEventsJournal,
  vehicleEventVisual,
} from './adminRecentEventsJournal.ts';

const toMaintenanceReasonCode = (reason: StartVehicleMaintenanceInput['reason']) =>
  reason === 'wheel' ? 'tire' : reason;

const maintenanceReasonLabels: Record<
  StartVehicleMaintenanceInput['reason'],
  string
> = {
  accident: 'ДТП',
  electrical: 'Електрообладнання',
  engine: 'Двигун',
  other: 'Інша причина',
  wheel: 'Колесо',
};

const vehicleClassLabels: Record<VehicleServiceClass, string> = {
  standard: 'Стандартний',
  vip: 'VIP',
};

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidResponse = (reason: string) =>
  new ApiError({
    kind: 'invalid_response',
    code: 'ADMIN_VEHICLES_RESPONSE_INVALID',
    message: 'Сервер повернув некоректні дані бортів.',
    details: { reason },
  });

const readRequiredString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'string' || candidate.trim().length === 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const readRequiredPositiveInteger = (value: JsonRecord, key: string) => {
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

const readRequiredBoolean = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'boolean') {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const readServiceClass = (value: JsonRecord): VehicleServiceClass => {
  const serviceClass = readRequiredString(value, 'serviceClass');
  if (serviceClass !== 'standard' && serviceClass !== 'vip') {
    throw invalidResponse('vehicle.serviceClass is unsupported.');
  }
  return serviceClass;
};

const readVehicleStatus = (value: JsonRecord): VehicleStatus => {
  const status = readRequiredString(value, 'status');
  if (
    status !== 'available' &&
    status !== 'in_use' &&
    status !== 'maintenance' &&
    status !== 'inactive'
  ) {
    throw invalidResponse('vehicle.status is unsupported.');
  }
  return status;
};

const readDriverReference = (value: unknown) => {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    throw invalidResponse('vehicle.assignedDriver is invalid.');
  }
  return {
    fullName: readRequiredString(value, 'fullName'),
    id: readRequiredString(value, 'id'),
  };
};

const readActiveShiftReference = (value: unknown) => {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    throw invalidResponse('vehicle.activeShift is invalid.');
  }
  return {
    id: readRequiredString(value, 'id'),
    startedAt: readRequiredString(value, 'startedAt'),
  };
};

const readNullableArchiveString = (input: JsonRecord, key: string): string | null => {
  const value = input[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !value.trim()) throw invalidResponse(`${key} is invalid.`);
  return value;
};

const readVehicle = (input: unknown): VehicleDto => {
  if (!isRecord(input)) {
    throw invalidResponse('vehicle is missing or invalid.');
  }

  const activeShift = readActiveShiftReference(input.activeShift);
  const assignedDriver = readDriverReference(input.assignedDriver);

  return {
    activeShift,
    archivedAt: readNullableArchiveString(input, 'archivedAt'),
    archivedByUserId: readNullableArchiveString(input, 'archivedByUserId'),
    assignedDriver: activeShift === null ? null : assignedDriver,
    createdAt: readRequiredString(input, 'createdAt'),
    id: readRequiredString(input, 'id'),
    isActive: readRequiredBoolean(input, 'isActive'),
    name: readRequiredString(input, 'name'),
    registrationNumber: readRequiredString(input, 'registrationNumber'),
    serviceClass: readServiceClass(input),
    status: readVehicleStatus(input),
    updatedAt: readRequiredString(input, 'updatedAt'),
    version: readRequiredPositiveInteger(input, 'version'),
  };
};

const readVehicleShiftHistoryItem = (
  input: unknown,
): VehicleShiftHistoryItem => {
  if (!isRecord(input) || !isRecord(input.driver)) {
    throw invalidResponse('vehicle shift history item is missing or invalid.');
  }

  const status = readRequiredString(input, 'status');
  if (status !== 'active' && status !== 'completed' && status !== 'force_ended') {
    throw invalidResponse('vehicle shift history status is unsupported.');
  }

  const endedAt = input.endedAt;
  if (endedAt !== null && typeof endedAt !== 'string') {
    throw invalidResponse('vehicle shift history endedAt is invalid.');
  }

  return {
    driver: {
      fullName: readRequiredString(input.driver, 'fullName'),
      id: readRequiredString(input.driver, 'id'),
    },
    endedAt,
    id: readRequiredString(input, 'id'),
    startedAt: readRequiredString(input, 'startedAt'),
    status,
  };
};

const readVehicleMaintenanceHistoryItem = (
  input: unknown,
): VehicleMaintenanceHistoryItem => {
  if (!isRecord(input)) {
    throw invalidResponse('vehicle maintenance history item is missing or invalid.');
  }

  const status = readRequiredString(input, 'status');
  if (status !== 'open' && status !== 'completed') {
    throw invalidResponse('vehicle maintenance history status is unsupported.');
  }

  const completedAt = input.completedAt;
  if (completedAt !== null && typeof completedAt !== 'string') {
    throw invalidResponse('vehicle maintenance history completedAt is invalid.');
  }

  return {
    completedAt,
    description: readRequiredString(input, 'description'),
    id: readRequiredString(input, 'id'),
    startedAt: readRequiredString(input, 'startedAt'),
    status,
  };
};

const readVehicleLifecycleHistoryItem = (
  input: unknown,
): VehicleLifecycleHistoryItem | null => {
  if (!isRecord(input)) {
    throw invalidResponse('vehicle lifecycle history item is missing or invalid.');
  }

  const action = readRequiredString(input, 'action').toLocaleLowerCase('en-US');
  const isActivated = action.includes('activate') && !action.includes('deactivate');
  const isDeactivated = action.includes('deactivate');

  const archiveType = action.includes('restor') ? 'restored' : action.includes('archiv') ? 'archived' : null;
  if (!isActivated && !isDeactivated && !archiveType) {
    return null;
  }

  return {
    createdAt: readRequiredString(input, 'createdAt'),
    description: archiveType === 'archived' ? 'Борт архівовано' : archiveType === 'restored' ? 'Борт відновлено з архіву' : isDeactivated ? 'Борт деактивовано' : 'Борт повернуто в роботу',
    id: readRequiredString(input, 'id'),
    type: archiveType ?? (isDeactivated ? 'deactivated' : 'activated'),
  };
};

const readVehicleList = (input: unknown) => {
  if (!Array.isArray(input)) {
    throw invalidResponse('vehicles list is missing or invalid.');
  }
  return input.map(readVehicle);
};

const readVehicleHistory = <Item>(
  input: unknown,
  mapItem: (value: unknown) => Item,
) => {
  if (!Array.isArray(input)) {
    throw invalidResponse('vehicle history is missing or invalid.');
  }
  return input.map(mapItem);
};

const sortHistoryNewestFirst = <Item extends { startedAt: string }>(
  items: readonly Item[],
) => [...items].sort((left, right) => right.startedAt.localeCompare(left.startedAt));

const sortLifecycleNewestFirst = <Item extends { createdAt: string }>(
  items: readonly Item[],
) => [...items].sort((left, right) => right.createdAt.localeCompare(left.createdAt));

/**
 * HTTP adapter for the complete currently approved Vehicles lifecycle.
 * Orders and GPS remain separate integration stages.
 */
export class HttpAdminVehiclesService implements AdminVehiclesService {
  readonly capabilities: Readonly<Record<AdminVehiclesCapability, boolean>>;

  readonly isReadOnly = false;

  private readonly transport: ApiTransport;

  private readonly recentEventsJournal: AdminRecentEventsJournal | null;

  constructor(
    transport: ApiTransport,
    recentEventsJournal: AdminRecentEventsJournal | null = null,
    options: {
      capabilities?: Partial<Record<AdminVehiclesCapability, boolean>>;
    } = {},
  ) {
    this.transport = transport;
    this.recentEventsJournal = recentEventsJournal;
    this.capabilities = {
      assign_driver: true,
      create: true,
      edit: true,
      lifecycle: true,
      maintenance: true,
      ...options.capabilities,
    };
  }

  async listVehicles(input: ListVehiclesInput = {}) {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/vehicles',
      ...(input.archiveState ? { query: { archiveState: input.archiveState } } : {}),
    });
    return { items: filterAdminVehicles(readVehicleList(response), input) };
  }

  async getVehicle(vehicleId: string) {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}`,
    });
    return readVehicle(response);
  }

  async listVehicleShiftHistory(vehicleId: string) {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/shifts`,
    });
    return sortHistoryNewestFirst(
      readVehicleHistory(response, readVehicleShiftHistoryItem),
    );
  }

  async listVehicleMaintenanceHistory(vehicleId: string) {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/maintenance-history`,
    });
    return sortHistoryNewestFirst(
      readVehicleHistory(response, readVehicleMaintenanceHistoryItem),
    );
  }

  async listVehicleLifecycleHistory(vehicleId: string) {
    const params = new URLSearchParams({
      entityId: vehicleId,
      entityType: 'vehicle',
    });
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/audit?${params.toString()}`,
    });
    return sortLifecycleNewestFirst(
      readVehicleHistory(response, readVehicleLifecycleHistoryItem).filter(
        (item): item is VehicleLifecycleHistoryItem => item !== null,
      ),
    );
  }

  async createVehicle(
    input: CreateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: input,
      idempotencyKey: options.idempotencyKey,
      method: 'POST',
      path: '/api/v1/vehicles',
    });
    const vehicle = readVehicle(response);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: `${vehicle.registrationNumber} · ${
        vehicleClassLabels[vehicle.serviceClass]
      }`,
      title: 'Борт створено',
    });
    return vehicle;
  }

  async assignDriver(
    vehicleId: string,
    input: AssignVehicleDriverInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    const path = `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/assigned-driver`;
    const response = await this.transport.request<unknown>(
      input.assignedDriver
        ? {
            authenticated: true,
            body: {
              driverId: input.assignedDriver.id,
              expectedVersion: input.expectedVersion,
            },
            idempotencyKey: options.idempotencyKey,
            method: 'PUT',
            path,
          }
        : {
            authenticated: true,
            body: { expectedVersion: input.expectedVersion },
            idempotencyKey: options.idempotencyKey,
            method: 'DELETE',
            path,
          },
    );
    const vehicle = readVehicle(response);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: input.assignedDriver
        ? `${input.assignedDriver.fullName} · ${vehicle.registrationNumber}`
        : `Водія знято · ${vehicle.registrationNumber}`,
      title: input.assignedDriver
        ? 'Водія закріплено за бортом'
        : 'Водія знято з борта',
    });
    return vehicle;
  }

  async updateVehicle(
    vehicleId: string,
    input: UpdateVehicleInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        expectedVersion: input.expectedVersion,
        name: input.name,
        registrationNumber: input.registrationNumber,
        serviceClass: input.serviceClass,
      },
      idempotencyKey: options.idempotencyKey,
      method: 'PATCH',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}`,
    });
    const vehicle = readVehicle(response);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: `${vehicle.registrationNumber} · Змінено номер або клас`,
      title: 'Борт оновлено',
    });
    return vehicle;
  }

  async startMaintenance(
    vehicleId: string,
    input: StartVehicleMaintenanceInput,
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        comment: getBreakdownRequestComment(input.reason, input.comment),
        expectedVersion: input.expectedVersion,
        reasonCode: toMaintenanceReasonCode(input.reason),
      },
      idempotencyKey: options.idempotencyKey,
      method: 'POST',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/maintenance/start`,
    });
    const vehicle = readVehicle(response);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: `${vehicle.registrationNumber} · ${
        maintenanceReasonLabels[input.reason]
      }`,
      title: 'Борт переведено в ремонт',
    });
    return vehicle;
  }

  async completeMaintenance(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: options.idempotencyKey,
      method: 'POST',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/maintenance/complete`,
    });
    const vehicle = readVehicle(response);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: `${vehicle.registrationNumber} · Ремонт завершено`,
      title: 'Борт повернуто в роботу',
    });
    return vehicle;
  }

  async archiveVehicle(vehicleId: string, input: { expectedVersion: number }, options: VehicleMutationOptions): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({ authenticated: true, method: 'POST', path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/archive`, body: { expectedVersion: input.expectedVersion }, idempotencyKey: options.idempotencyKey });
    return readVehicle(response);
  }

  async restoreVehicle(vehicleId: string, input: { expectedVersion: number }, options: VehicleMutationOptions): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({ authenticated: true, method: 'POST', path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/restore`, body: { expectedVersion: input.expectedVersion }, idempotencyKey: options.idempotencyKey });
    return readVehicle(response);
  }

  async activateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: options.idempotencyKey,
      method: 'POST',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/activate`,
    });
    const vehicle = readVehicle(response);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: vehicle.registrationNumber,
      title: 'Борт повернуто в роботу',
    });
    return vehicle;
  }

  async deactivateVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<VehicleDto> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: options.idempotencyKey,
      method: 'POST',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}/deactivate`,
    });
    const vehicle = readVehicle(response);
    this.recentEventsJournal?.record({
      ...vehicleEventVisual,
      description: vehicle.registrationNumber,
      title: 'Борт виведено з роботи',
    });
    return vehicle;
  }

  async deleteVehicle(
    vehicleId: string,
    input: { expectedVersion: number },
    options: VehicleMutationOptions,
  ): Promise<DeleteVehicleResult> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: options.idempotencyKey,
      method: 'DELETE',
      path: `/api/v1/vehicles/${encodeURIComponent(vehicleId)}`,
    });
    if (!isRecord(response) || response.id !== vehicleId || response.deleted !== true) {
      throw invalidResponse('vehicle delete response is missing or invalid.');
    }
    return { deleted: true, vehicleId };
  }
}
