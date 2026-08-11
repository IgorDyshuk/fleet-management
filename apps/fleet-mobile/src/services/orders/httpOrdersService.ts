import { ApiError, type ApiTransport } from '@project-fleet/api-client';

import type {
  AssignVehicleInput,
  PendingUrgentAssignmentInput,
  OrderCommandInput,
  CreateOrderInput,
  OrderActiveVehicleShift,
  OrderAttentionChange,
  OrderAttentionReason,
  OrderAttentionReasonCode,
  OrderAttentionSource,
  OrderAssignmentStatus,
  OrderAssignedVehicle,
  OrderDetail,
  OrderFinancialPlan,
  OrderHistoryActor,
  OrderHistoryActorRole,
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryField,
  OrderHistoryValue,
  OrderListItem,
  OrderOperationType,
  OrderOperationTypeOption,
  OrderPriority,
  OrdersService,
  OrderServiceClass,
  OrderStatus,
  OrderTripStage,
  OrderVehicleAssignment,
  UpdateOrderInput,
} from './ordersModel.ts';

type JsonRecord = Record<string, unknown>;

const operationTypes = new Set<OrderOperationType>([
  'mortuary_pickup',
  'home_carry_out',
  'cemetery_procession',
  'cremation_transit',
]);

// The production directory used the older codes before the mobile contract was
// agreed. Keep accepting them while the directory is migrated, but expose one
// stable code to every mobile screen.
const legacyOperationTypeCodes: Record<string, OrderOperationType> = {
  home_carryout: 'home_carry_out',
  morgue_pickup: 'mortuary_pickup',
};

const operationTypeNames: Record<string, OrderOperationType> = {
  'винос з дому': 'home_carry_out',
  'забір у морг': 'mortuary_pickup',
  'процесія на кладовище': 'cemetery_procession',
  'транзит на кремацію': 'cremation_transit',
};

const normalizeOperationTypeCode = (code: string, name?: string): OrderOperationType | null => {
  const normalized = legacyOperationTypeCodes[code] ?? code;
  if (operationTypes.has(normalized as OrderOperationType)) {
    return normalized as OrderOperationType;
  }
  const normalizedName = name?.trim().toLocaleLowerCase('uk-UA');
  return normalizedName && operationTypeNames[normalizedName]
    ? operationTypeNames[normalizedName]
    : null;
};

const historyFields = new Set<OrderHistoryField>([
  'assignedVehicle',
  'assignmentStatus',
  'clientPriceMinor',
  'customerName',
  'customerPhone',
  'deceasedWeightKg',
  'destinationAddress',
  'dispatcherComment',
  'operationType',
  'pickupAddress',
  'priority',
  'scheduledAt',
  'serviceClass',
  'status',
]);

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidResponse = (reason: string) =>
  new ApiError({
    code: 'ORDERS_RESPONSE_INVALID',
    details: { reason },
    kind: 'invalid_response',
    message: 'Сервер повернув некоректні дані замовлення.',
  });

const requiredString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'string' || candidate.trim().length === 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const nullableString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (candidate === null || candidate === undefined) return null;
  if (typeof candidate !== 'string') throw invalidResponse(`${key} is invalid.`);
  return candidate;
};

const requiredNonNegativeInteger = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const requiredPositiveInteger = (value: JsonRecord, key: string) => {
  const candidate = requiredNonNegativeInteger(value, key);
  if (candidate < 1) throw invalidResponse(`${key} must be positive.`);
  return candidate;
};

const nullablePositiveInteger = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (candidate === null || candidate === undefined) return null;
  if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < 1) {
    throw invalidResponse(`${key} is invalid.`);
  }
  return candidate;
};

const nullableNonNegativeInteger = (value: unknown, key: string) => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw invalidResponse(`${key} is invalid.`);
  }
  return value;
};

const hasField = (value: JsonRecord, key: string) =>
  Object.prototype.hasOwnProperty.call(value, key);

const readAssignmentStatus = (value: unknown): OrderAssignmentStatus => {
  const statuses: readonly OrderAssignmentStatus[] = [
    'scheduled', 'pending_driver', 'confirmed', 'timed_out', 'superseded',
    'completed', 'cancelled',
  ];
  if (typeof value !== 'string' || !statuses.includes(value as OrderAssignmentStatus)) {
    throw invalidResponse('assignment.status is unsupported.');
  }
  return value as OrderAssignmentStatus;
};

const readTripStage = (value: unknown): OrderTripStage => {
  const stages: readonly OrderTripStage[] = [
    'not_started', 'departed_to_pickup', 'arrived_pickup',
    'departed_to_destination', 'completed',
  ];
  if (typeof value !== 'string' || !stages.includes(value as OrderTripStage)) {
    throw invalidResponse('tripStage is unsupported.');
  }
  return value as OrderTripStage;
};

const readActor = (value: unknown, field: string): OrderHistoryActor => {
  if (!isRecord(value)) throw invalidResponse(`${field} is missing or invalid.`);
  const roles = ['admin', 'dispatcher', 'driver', 'logist', 'system'] as const;
  if (typeof value.role !== 'string' || !roles.includes(value.role as typeof roles[number])) {
    throw invalidResponse(`${field}.role is unsupported.`);
  }
  return {
    id: requiredString(value, 'id'),
    name: requiredString(value, 'name'),
    role: value.role as OrderHistoryActor['role'],
  };
};

/** Optional management fields are read only when the backend sends them. */
const readManagementProjection = (input: JsonRecord): Partial<OrderListItem> => {
  const projection: Partial<OrderListItem> = {};

  if (hasField(input, 'scheduledEndAt')) {
    projection.scheduledEndAt = nullableString(input, 'scheduledEndAt');
  }
  if (hasField(input, 'updatedAt')) {
    projection.updatedAt = requiredString(input, 'updatedAt');
  }
  if (hasField(input, 'tripStage')) {
    projection.tripStage = input.tripStage === null ? null : readTripStage(input.tripStage);
  }

  if (hasField(input, 'assignedVehicle')) {
    if (input.assignedVehicle === null) {
      projection.assignedVehicle = null;
    } else if (isRecord(input.assignedVehicle)) {
      projection.assignedVehicle = {
        boardNumber: requiredString(input.assignedVehicle, 'boardNumber'),
        id: requiredString(input.assignedVehicle, 'id'),
        model: requiredString(input.assignedVehicle, 'model'),
        plateNumber: nullableString(input.assignedVehicle, 'plateNumber'),
      } satisfies OrderAssignedVehicle;
    } else {
      throw invalidResponse('assignedVehicle is invalid.');
    }
  }

  if (hasField(input, 'activeVehicleShift')) {
    if (input.activeVehicleShift === null) {
      projection.activeVehicleShift = null;
    } else if (isRecord(input.activeVehicleShift)) {
      const driver = input.activeVehicleShift.driver;
      if (!isRecord(driver)) throw invalidResponse('activeVehicleShift.driver is invalid.');
      projection.activeVehicleShift = {
        driver: {
          id: requiredString(driver, 'id'),
          name: requiredString(driver, 'name'),
        },
        id: requiredString(input.activeVehicleShift, 'id'),
        startedAt: requiredString(input.activeVehicleShift, 'startedAt'),
      } satisfies OrderActiveVehicleShift;
    } else {
      throw invalidResponse('activeVehicleShift is invalid.');
    }
  }

  if (hasField(input, 'assignment')) {
    if (input.assignment === null) {
      projection.assignment = null;
    } else if (isRecord(input.assignment)) {
      projection.assignment = {
        assignedAt: requiredString(input.assignment, 'assignedAt'),
        assignedBy: readActor(input.assignment.assignedBy, 'assignment.assignedBy'),
        confirmationExpiresAt: nullableString(input.assignment, 'confirmationExpiresAt'),
        id: requiredString(input.assignment, 'id'),
        orderId: requiredString(input.assignment, 'orderId'),
        plannedExecutorPaymentMinor: nullableNonNegativeInteger(
          input.assignment.plannedExecutorPaymentMinor,
          'assignment.plannedExecutorPaymentMinor',
        ),
        status: readAssignmentStatus(input.assignment.status),
        vehicleId: requiredString(input.assignment, 'vehicleId'),
      } satisfies OrderVehicleAssignment;
    } else {
      throw invalidResponse('assignment is invalid.');
    }
  }

  if (hasField(input, 'financialPlan')) {
    if (input.financialPlan === null) {
      projection.financialPlan = null;
    } else if (isRecord(input.financialPlan)) {
      projection.financialPlan = {
        companyRemainderMinor: nullableNonNegativeInteger(
          input.financialPlan.companyRemainderMinor,
          'financialPlan.companyRemainderMinor',
        ),
        plannedExecutorPaymentMinor: requiredNonNegativeInteger(
          input.financialPlan,
          'plannedExecutorPaymentMinor',
        ),
        recordedAt: requiredString(input.financialPlan, 'recordedAt'),
        recordedBy: readActor(input.financialPlan.recordedBy, 'financialPlan.recordedBy'),
      } satisfies OrderFinancialPlan;
    } else {
      throw invalidResponse('financialPlan is invalid.');
    }
  }

  if (hasField(input, 'attentionReasons')) {
    if (!Array.isArray(input.attentionReasons)) {
      throw invalidResponse('attentionReasons is invalid.');
    }
    projection.attentionReasons = input.attentionReasons.map((item, index) => {
      if (!isRecord(item)) throw invalidResponse(`attentionReasons[${index}] is invalid.`);
      const sources = ['dispatcher', 'driver', 'logist', 'system'] as const;
      if (typeof item.source !== 'string' || !sources.includes(item.source as typeof sources[number])) {
        throw invalidResponse(`attentionReasons[${index}].source is unsupported.`);
      }
      return {
        code: requiredString(item, 'code') as OrderAttentionReasonCode,
        detectedAt: requiredString(item, 'detectedAt'),
        details: readAttentionDetails(item.details, `attentionReasons[${index}].details`),
        resolvedAt: nullableString(item, 'resolvedAt'),
        resolvedBy: item.resolvedBy === null || item.resolvedBy === undefined
          ? null
          : readActor(item.resolvedBy, `attentionReasons[${index}].resolvedBy`),
        source: item.source as OrderAttentionSource,
        summary: requiredString(item, 'summary'),
      } satisfies OrderAttentionReason;
    });
  }

  return projection;
};

const readPriority = (value: JsonRecord): OrderPriority => {
  const priority = requiredString(value, 'priority');
  if (priority !== 'urgent' && priority !== 'planned') {
    throw invalidResponse('priority is unsupported.');
  }
  return priority;
};

const readServiceClass = (value: JsonRecord): OrderServiceClass => {
  const serviceClass = requiredString(value, 'serviceClass');
  if (serviceClass !== 'standard' && serviceClass !== 'vip') {
    throw invalidResponse('serviceClass is unsupported.');
  }
  return serviceClass;
};

const readStatus = (value: unknown): OrderStatus => {
  if (
    value !== 'created' &&
    value !== 'waiting_logist' &&
    value !== 'assigned' &&
    value !== 'in_progress' &&
    value !== 'completed' &&
    value !== 'cancelled'
  ) {
    throw invalidResponse('status is unsupported.');
  }
  return value;
};

const readOperationType = (value: unknown): OrderOperationType => {
  if (!isRecord(value)) throw invalidResponse('operationType is missing or invalid.');
  const code = requiredString(value, 'code');
  const normalized = normalizeOperationTypeCode(code);
  if (!normalized) {
    throw invalidResponse('operationType.code is unsupported.');
  }
  return normalized;
};

const readAttentionDetails = (
  value: unknown,
  path: string,
): OrderAttentionReason['details'] => {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) throw invalidResponse(`${path} is invalid.`);
  const changes = value.changes;
  if (changes === undefined) return value as OrderAttentionReason['details'];
  if (!Array.isArray(changes)) throw invalidResponse(`${path}.changes is invalid.`);
  const normalizedChanges = changes.map((change, index) => {
    if (!isRecord(change)) throw invalidResponse(`${path}.changes[${index}] is invalid.`);
    const field = requiredString(change, 'field');
    const readValue = (key: 'before' | 'after') => {
      const candidate = change[key];
      if (candidate === null || typeof candidate === 'string' || typeof candidate === 'number') {
        return candidate;
      }
      throw invalidResponse(`${path}.changes[${index}].${key} is invalid.`);
    };
    return {
      after: readValue('after'),
      before: readValue('before'),
      field,
    } satisfies OrderAttentionChange;
  });
  return { ...value, changes: normalizedChanges } as OrderAttentionReason['details'];
};

const readListItem = (input: unknown): OrderListItem => {
  if (!isRecord(input)) throw invalidResponse('order is missing or invalid.');
  return {
    createdAt: requiredString(input, 'createdAt'),
    customerName: nullableString(input, 'customerName'),
    destinationAddress: requiredString(input, 'destinationAddress'),
    id: requiredString(input, 'id'),
    operationType: readOperationType(input.operationType),
    orderNumber: requiredString(input, 'publicNumber'),
    pickupAddress: requiredString(input, 'pickupAddress'),
    priority: readPriority(input),
    scheduledAt: requiredString(input, 'scheduledAt'),
    serviceClass: readServiceClass(input),
    status: readStatus(input.status),
    ...readManagementProjection(input),
  };
};

const readOrder = (input: unknown): OrderDetail => {
  if (!isRecord(input)) throw invalidResponse('order is missing or invalid.');
  const listItem = readListItem(input);
  const createdBy = input.createdBy;
  if (!isRecord(createdBy)) throw invalidResponse('createdBy is missing or invalid.');

  return {
    ...listItem,
    clientPriceMinor: requiredNonNegativeInteger(input, 'clientPriceMinor'),
    customerPhone: nullableString(input, 'customerPhone'),
    deceasedWeightKg: nullablePositiveInteger(input, 'deceasedWeightKg'),
    dispatcherComment: nullableString(input, 'dispatcherComment'),
    dispatcherName: requiredString(createdBy, 'name'),
    historyCount: requiredNonNegativeInteger(input, 'historyCount'),
    version: requiredPositiveInteger(input, 'version'),
  };
};

const readActorRole = (value: unknown): OrderHistoryActorRole => {
  if (
    value !== 'admin' &&
    value !== 'dispatcher' &&
    value !== 'driver' &&
    value !== 'logist' &&
    value !== 'system'
  ) {
    throw invalidResponse('history.actor.role is unsupported.');
  }
  return value;
};

const readHistoryValue = (
  value: unknown,
  field: OrderHistoryField,
  operationTypesById: ReadonlyMap<string, OrderOperationType> | null,
): OrderHistoryValue => {
  if (value === null || typeof value === 'string' || typeof value === 'number') return value;
  if (field === 'operationType' && isRecord(value)) {
    const code = requiredString(value, 'code');
    return normalizeOperationTypeCode(code, typeof value.name === 'string' ? value.name : undefined) ?? code;
  }
  throw invalidResponse(`history change ${field} value is invalid.`);
};

const readHistoryChange = (
  input: unknown,
  operationTypesById: ReadonlyMap<string, OrderOperationType> | null,
): OrderHistoryChange => {
  if (!isRecord(input)) throw invalidResponse('history change is missing or invalid.');
  const rawField = requiredString(input, 'field');
  // Staging currently returns the persistence field name even though the
  // documented client contract calls it `operationType`. Normalize it at the
  // boundary so presentation code stays independent from database UUIDs.
  const field = rawField === 'operationTypeId' ? 'operationType' : rawField;
  if (!historyFields.has(field as OrderHistoryField)) {
    throw invalidResponse(`history change field "${rawField}" is unsupported.`);
  }
  const typedField = field as OrderHistoryField;
  const normalizeValue = (value: unknown) => {
    if (typedField !== 'operationType' || typeof value !== 'string') {
      return readHistoryValue(value, typedField, operationTypesById);
    }
    return operationTypesById?.get(value) ?? normalizeOperationTypeCode(value) ?? value;
  };
  return {
    after: normalizeValue(input.after),
    before: normalizeValue(input.before),
    field: typedField,
  };
};

const readHistoryEntry = (
  input: unknown,
  operationTypesById: ReadonlyMap<string, OrderOperationType> | null,
): OrderHistoryEntry => {
  if (!isRecord(input)) throw invalidResponse('history entry is missing or invalid.');
  const actor = input.actor;
  if (!isRecord(actor)) throw invalidResponse('history actor is missing or invalid.');
  const changes = input.changes;
  if (!Array.isArray(changes)) throw invalidResponse('history changes are missing or invalid.');
  const type = requiredString(input, 'type');
  if (type !== 'created' && type !== 'updated' && type !== 'status_changed') {
    throw invalidResponse('history type is unsupported.');
  }
  const actorId = actor.id;
  if (actorId !== null && actorId !== undefined && typeof actorId !== 'string') {
    throw invalidResponse('history.actor.id is invalid.');
  }
  const versionBefore = nullablePositiveInteger(input, 'versionBefore');
  const versionAfter = nullablePositiveInteger(input, 'versionAfter');
  return {
    actor: {
      id: actorId || 'system',
      name: requiredString(actor, 'name'),
      role: readActorRole(actor.role),
    },
    changes: changes.map((change) => readHistoryChange(change, operationTypesById)),
    id: requiredString(input, 'id'),
    occurredAt: requiredString(input, 'occurredAt'),
    orderId: requiredString(input, 'orderId'),
    statusAtChange: readStatus(input.statusAtChange),
    summary: typeof input.summary === 'string' ? input.summary : '',
    type,
    version: versionAfter,
    versionAfter,
    versionBefore,
  };
};

const includesOperationTypeIdChange = (entry: unknown) =>
  isRecord(entry) &&
  Array.isArray(entry.changes) &&
  entry.changes.some((change) => isRecord(change) && change.field === 'operationTypeId');

const createIdempotencyKey = (operation: 'create' | 'update', orderId?: string) =>
  `mobile-orders-${operation}-${orderId ?? 'new'}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const invalidInput = (message: string) =>
  new ApiError({ code: 'ORDERS_INPUT_INVALID', kind: 'validation', message });

const assertMutationInput = (input: CreateOrderInput | UpdateOrderInput) => {
  if (!Number.isInteger(input.clientPriceMinor) || input.clientPriceMinor < 0) {
    throw invalidInput('Ціна для клієнта має бути вказана коректно.');
  }
  if (input.deceasedWeightKg !== null && input.deceasedWeightKg !== undefined && (!Number.isInteger(input.deceasedWeightKg) || input.deceasedWeightKg < 1)) {
    throw invalidInput('Вага покійного має бути вказана коректно.');
  }
  if (!input.customerName.trim() || !input.customerPhone.trim() || !input.pickupAddress.trim() || !input.destinationAddress.trim()) {
    throw invalidInput('Заповніть обов’язкові дані замовлення.');
  }
};

interface OperationTypeResponse {
  code: OrderOperationType;
  id: string;
  name: string;
}

interface OperationTypeDirectory {
  codesById: Map<string, OrderOperationType>;
  ids: Map<OrderOperationType, string>;
  options: OrderOperationTypeOption[];
}

/**
 * Server adapter for dispatcher and admin order views.  It deliberately has no
 * UI state: auth/refresh/error normalization stays in ApiTransport, while this
 * class owns the order-contract mapping and operation-type lookup.
 */
export class HttpOrdersService implements OrdersService {
  private operationTypeDirectory: Promise<OperationTypeDirectory> | null = null;
  private readonly transport: ApiTransport;

  constructor(transport: ApiTransport) {
    this.transport = transport;
  }

  async listOrders(): Promise<OrderListItem[]> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/orders',
    });
    if (!Array.isArray(response)) throw invalidResponse('orders list is missing or invalid.');
    return response.map(readListItem).sort((left, right) =>
      Date.parse(right.createdAt) - Date.parse(left.createdAt));
  }

  async listOperationTypes(): Promise<OrderOperationTypeOption[]> {
    const directory = await this.getOperationTypeDirectory();
    return directory.options.map((option) => ({ ...option }));
  }

  async getOrder(orderId: string): Promise<OrderDetail> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/orders/${encodeURIComponent(orderId)}`,
    });
    return readOrder(response);
  }

  async listOrderHistory(orderId: string): Promise<OrderHistoryEntry[]> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/orders/${encodeURIComponent(orderId)}/history`,
    });
    if (!Array.isArray(response)) throw invalidResponse('order history is missing or invalid.');
    // Read the directory only when needed: the server currently emits
    // operationTypeId in some audit changes, while mobile presents canonical
    // operation codes.
    const directory = response.some(includesOperationTypeIdChange)
      ? await this.getOperationTypeDirectory().catch(() => null)
      : null;
    return response.map((entry) => readHistoryEntry(entry, directory?.codesById ?? null)).sort((left, right) =>
      Date.parse(right.occurredAt) - Date.parse(left.occurredAt) ||
      (right.versionAfter ?? 0) - (left.versionAfter ?? 0));
  }

  async createOrder(input: CreateOrderInput): Promise<OrderDetail> {
    assertMutationInput(input);
    const operationTypeId = await this.getOperationTypeId(input.operationType);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: this.toMutationBody(input, operationTypeId),
      idempotencyKey: createIdempotencyKey('create'),
      method: 'POST',
      path: '/api/v1/orders',
    });
    return readOrder(response);
  }

  async assignVehicle(
    _orderId: string,
    _input: AssignVehicleInput,
  ): Promise<OrderDetail> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію призначення борта ще не підключено.',
    });
  }

  async cancelPendingUrgentAssignment(
    _orderId: string,
    _input: PendingUrgentAssignmentInput,
  ): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію очікування водія ще не підключено.' });
  }

  async confirmAssignmentReview(
    _orderId: string,
    _input: OrderCommandInput,
  ): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію перевірки призначення ще не підключено.' });
  }

  async reportInProgressProblem(
    _orderId: string,
    _input: OrderCommandInput,
  ): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію проблеми виконання ще не підключено.' });
  }

  async timeoutPendingUrgentAssignment(
    _orderId: string,
    _input: PendingUrgentAssignmentInput,
  ): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію очікування водія ще не підключено.' });
  }

  async updateOrder(orderId: string, input: UpdateOrderInput): Promise<OrderDetail> {
    assertMutationInput(input);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw invalidInput('Версія замовлення має бути вказана коректно.');
    }
    const operationTypeId = await this.getOperationTypeId(input.operationType);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { ...this.toMutationBody(input, operationTypeId), expectedVersion: input.expectedVersion },
      idempotencyKey: createIdempotencyKey('update', orderId),
      method: 'PATCH',
      path: `/api/v1/orders/${encodeURIComponent(orderId)}`,
    });
    return readOrder(response);
  }

  private async getOperationTypeId(code: OrderOperationType) {
    const id = (await this.getOperationTypeDirectory()).ids.get(code);
    if (!id) {
      throw new ApiError({
        code: 'ORDER_OPERATION_TYPE_UNAVAILABLE',
        kind: 'validation',
        message: 'Обраний тип операції зараз недоступний.',
      });
    }
    return id;
  }

  private async getOperationTypeDirectory() {
    if (!this.operationTypeDirectory) {
      this.operationTypeDirectory = this.loadOperationTypeDirectory().catch((error: unknown) => {
        this.operationTypeDirectory = null;
        throw error;
      });
    }
    return this.operationTypeDirectory;
  }

  private async loadOperationTypeDirectory(): Promise<OperationTypeDirectory> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/operation-types',
    });
    if (!Array.isArray(response)) throw invalidResponse('operation types are missing or invalid.');
    const codesById = new Map<string, OrderOperationType>();
    const ids = new Map<OrderOperationType, string>();
    const options: OrderOperationTypeOption[] = [];
    response.forEach((item) => {
      if (!isRecord(item)) throw invalidResponse('operation type is missing or invalid.');
      const rawCode = requiredString(item, 'code');
      const name = requiredString(item, 'name');
      const code = normalizeOperationTypeCode(rawCode, name);
      // The backend directory can grow independently. Unknown operation types
      // must not break all existing mobile order flows.
      if (!code) return;
      const candidate: OperationTypeResponse = {
        code,
        id: requiredString(item, 'id'),
        name,
      };
      // Some API versions return an already filtered active directory and omit
      // `isActive`. Only an explicit `false` means the operation is disabled.
      if (item.isActive === false) return;
      ids.set(candidate.code, candidate.id);
      codesById.set(candidate.id, candidate.code);
      options.push({ code: candidate.code, name: candidate.name });
    });
    return { codesById, ids, options };
  }

  private toMutationBody(input: CreateOrderInput | UpdateOrderInput, operationTypeId: string) {
    return {
      clientPriceMinor: input.clientPriceMinor,
      customerName: input.customerName.trim(),
      customerPhone: input.customerPhone.trim(),
      deceasedWeightKg: input.deceasedWeightKg ?? null,
      destinationAddress: input.destinationAddress.trim(),
      dispatcherComment: input.dispatcherComment?.trim() || null,
      operationTypeId,
      pickupAddress: input.pickupAddress.trim(),
      priority: input.priority,
      scheduledAt: input.scheduledAt,
      serviceClass: input.serviceClass,
    };
  }
}
