import { ApiError, type ApiTransport } from '@project-fleet/api-client';
import { orderOperationLabels } from '@project-fleet/shared';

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
  OrderCompletionSnapshot,
  OrderDetail,
  OrderFinancialPlan,
  OrderHistoryActor,
  OrderHistoryActorRole,
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryPage,
  OrderHistoryPageRequestOptions,
  OrderHistoryEventType,
  OrderHistoryField,
  OrderHistoryValue,
  OrderListItem,
  OrderOperationType,
  OrderOperationTypeOption,
  OrderPriority,
  OrdersService,
  TerminalOrdersPage,
  TerminalOrdersPageRequestOptions,
  OrderServiceClass,
  OrderStatus,
  OrderTripStage,
  OrderVehicleAssignment,
  OrderVehicleCandidate,
  ReassignVehicleInput,
  UpdateOrderInput,
} from './ordersModel.ts';

type JsonRecord = Record<string, unknown>;

const isTerminalOrderStatus = (status: OrderStatus) =>
  status === 'completed' || status === 'cancelled';

const normalizeOrderSearch = (value = '') => value.trim().toLocaleLowerCase('uk-UA');

const matchesOrderSearch = (order: OrderListItem, search = '') => {
  const query = normalizeOrderSearch(search);
  if (!query) return true;
  return [
    order.orderNumber,
    order.customerName,
    order.pickupAddress,
    order.destinationAddress,
  ].some((value) => value?.toLocaleLowerCase('uk-UA').includes(query));
};

const sortTerminalOrders = (orders: readonly OrderListItem[]) => [...orders].sort((left, right) => {
  const byUpdatedAt = Date.parse(right.updatedAt ?? right.createdAt)
    - Date.parse(left.updatedAt ?? left.createdAt);
  return byUpdatedAt || right.id.localeCompare(left.id);
});

const operationTypes = new Set<string>(Object.keys(orderOperationLabels));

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
  'attentionReason',
  'assignedVehicle',
  'assignmentStatus',
  'clientPriceMinor',
  'companyRemainderMinor',
  'customerName',
  'customerPhone',
  'deceasedWeightKg',
  'destinationAddress',
  'dispatcherComment',
  'operationType',
  'pickupAddress',
  'plannedExecutorPaymentMinor',
  'priority',
  'resolvedAttentionCodes',
  'scheduledAt',
  'serviceClass',
  'status',
  'tripStage',
  'vehicleId',
]);

// Historical staging data predates the mobile history contract in a few
// deployments. Normalize persistence-oriented names at the HTTP boundary so
// one legacy audit change cannot make the whole order timeline unavailable.
const historyFieldAliases: Readonly<Record<string, OrderHistoryField>> = {
  assignedVehicleId: 'vehicleId',
  attentionReasonCode: 'attentionReason',
  companyBalanceMinor: 'companyRemainderMinor',
  executorPaymentMinor: 'plannedExecutorPaymentMinor',
  orderStatus: 'status',
  vehicle: 'vehicleId',
};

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

const nullableInteger = (value: unknown, key: string) => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw invalidResponse(`${key} is invalid.`);
  }
  return value;
};

const hasField = (value: JsonRecord, key: string) =>
  Object.prototype.hasOwnProperty.call(value, key);

const firstString = (...values: unknown[]) =>
  values.find((value): value is string => typeof value === 'string' && value.trim().length > 0)
  ?? null;

const readOptionalManagementField = (reader: () => void) => {
  try {
    reader();
  } catch (cause) {
    if (!(cause instanceof ApiError) || cause.code !== 'ORDERS_RESPONSE_INVALID') {
      throw cause;
    }
  }
};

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

const tripStages = new Set<OrderTripStage>([
  'not_started', 'assigned', 'pending_driver', 'departed_to_pickup',
  'arrived_pickup', 'departed_to_destination', 'completed', 'rejected',
  'reassignment',
]);

const isTripStage = (value: unknown): value is OrderTripStage =>
  typeof value === 'string' && tripStages.has(value as OrderTripStage);

const readTripStage = (value: unknown): OrderTripStage => {
  if (!isTripStage(value)) {
    throw invalidResponse('tripStage is unsupported.');
  }
  return value;
};

const readActor = (value: unknown, field: string): OrderHistoryActor => {
  if (!isRecord(value)) throw invalidResponse(`${field} is missing or invalid.`);
  const roles = ['admin', 'dispatcher', 'driver', 'logist', 'system'] as const;
  if (typeof value.role !== 'string' || !roles.includes(value.role as typeof roles[number])) {
    throw invalidResponse(`${field}.role is unsupported.`);
  }
  return {
    id: requiredString(value, 'id'),
    name: typeof value.name === 'string' ? value.name : requiredString(value, 'fullName'),
    role: value.role as OrderHistoryActor['role'],
  };
};

const readCandidateAdjacentOrder = (
  value: unknown,
  path: string,
): OrderVehicleCandidate['previousOrder'] => {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) throw invalidResponse(`${path} is invalid.`);
  return {
    id: requiredString(value, 'id'),
    orderNumber: typeof value.publicNumber === 'string'
      ? value.publicNumber
      : requiredString(value, 'orderNumber'),
    scheduledAt: requiredString(value, 'scheduledAt'),
    scheduledEndAt: nullableString(value, 'scheduledEndAt'),
  };
};

const readVehicleCandidate = (value: unknown, index: number): OrderVehicleCandidate => {
  if (!isRecord(value)) throw invalidResponse(`vehicleCandidates[${index}] is invalid.`);
  // A candidate is a display projection. Older production deployments expose
  // the same business decision with slightly different optional display names,
  // so only the board identifier is required to keep a safe selectable card.
  const vehicle = isRecord(value.vehicle) ? value.vehicle : null;
  const availability = value.availability === 'warning' || value.availability === 'unavailable'
    ? value.availability
    : 'available';
  const serviceClass = value.serviceClass === 'vip' ? 'vip' : 'standard';
  const readStringArray = (key: string, optional = false) => {
    const candidate = value[key];
    if (optional && candidate === undefined) return [];
    if (!Array.isArray(candidate) || candidate.some((item) => typeof item !== 'string')) {
      throw invalidResponse(`vehicleCandidates[${index}].${key} is invalid.`);
    }
    return candidate as string[];
  };
  const activeShift = value.activeShift === null || value.activeShift === undefined
    ? null
    : (() => {
        if (!isRecord(value.activeShift)) return null;
        const driver = isRecord(value.activeShift.driver) ? value.activeShift.driver : null;
        const id = typeof value.activeShift.id === 'string' ? value.activeShift.id : null;
        const startedAt = typeof value.activeShift.startedAt === 'string'
          ? value.activeShift.startedAt
          : typeof value.activeShift.started_at === 'string' ? value.activeShift.started_at : null;
        if (!id || !startedAt) return null;
        return {
          driverId: typeof value.activeShift.driverId === 'string'
            ? value.activeShift.driverId
            : driver && typeof driver.id === 'string' ? driver.id : null,
          driverName: typeof value.activeShift.driverName === 'string'
            ? value.activeShift.driverName
            : driver && typeof driver.fullName === 'string'
              ? driver.fullName
              : driver && typeof driver.name === 'string' ? driver.name : null,
          id,
          startedAt,
        };
      })();
  const freeInterval = value.freeInterval === null || value.freeInterval === undefined
    ? null
    : (() => {
        if (!isRecord(value.freeInterval)) return null;
        const endAt = typeof value.freeInterval.endAt === 'string'
          ? value.freeInterval.endAt
          : typeof value.freeInterval.end === 'string'
            ? value.freeInterval.end
            : typeof value.freeInterval.to === 'string' ? value.freeInterval.to : null;
        const startAt = typeof value.freeInterval.startAt === 'string'
          ? value.freeInterval.startAt
          : typeof value.freeInterval.start === 'string'
            ? value.freeInterval.start
            : typeof value.freeInterval.from === 'string' ? value.freeInterval.from : null;
        if (!startAt || !endAt) return null;
        return {
          endAt,
          startAt,
        };
      })();
  const readOptionalAdjacentOrder = (candidate: unknown, path: string) => {
    try {
      return readCandidateAdjacentOrder(candidate, path);
    } catch {
      return null;
    }
  };
  const previousOrder = readOptionalAdjacentOrder(
    value.previousOrder,
    `vehicleCandidates[${index}].previousOrder`,
  );
  const nextOrder = readOptionalAdjacentOrder(
    value.nextOrder,
    `vehicleCandidates[${index}].nextOrder`,
  );
  const warningReasons = readStringArray('warningReasons', true);
  const warningSources = readStringArray('warningSources', true);
  const hasBeforeWarning = warningReasons.includes('short_turnaround_before');
  const hasAfterWarning = warningReasons.includes('short_turnaround_after');
  const hasPreviousSource = warningSources.includes('previous_order');
  const hasNextSource = warningSources.includes('next_order');

  // The current API contract guarantees that a warning always identifies its
  // real neighbouring reservation. Reject a contradictory response instead of
  // rendering an unexplained warning card for the logist.
  if ((hasBeforeWarning && (!previousOrder || !hasPreviousSource))
    || (hasAfterWarning && (!nextOrder || !hasNextSource))) {
    throw invalidResponse(`vehicleCandidates[${index}] warning neighbour is missing.`);
  }
  return {
    activeShift,
    availability,
    blockedReason: nullableString(value, 'blockedReason'),
    boardNumber: typeof value.boardNumber === 'string'
      ? value.boardNumber
      : typeof value.name === 'string' ? value.name
        : vehicle && typeof vehicle.boardNumber === 'string' ? vehicle.boardNumber
          : vehicle && typeof vehicle.name === 'string' ? vehicle.name : `Борт ${index + 1}`,
    freeInterval,
    model: typeof value.model === 'string' ? value.model
      : vehicle && typeof vehicle.model === 'string' ? vehicle.model : 'Модель не вказано',
    nextOrder,
    plateNumber: typeof value.plateNumber === 'string'
      ? value.plateNumber
      : typeof value.registrationNumber === 'string' ? value.registrationNumber
        : vehicle && typeof vehicle.plateNumber === 'string' ? vehicle.plateNumber
          : vehicle && typeof vehicle.registrationNumber === 'string' ? vehicle.registrationNumber : null,
    previousOrder,
    serviceClass,
    technicalStatus: typeof value.technicalStatus === 'string'
      ? value.technicalStatus
      : typeof value.status === 'string' ? value.status : 'unknown',
    vehicleId: typeof value.vehicleId === 'string'
      ? value.vehicleId
      : vehicle ? requiredString(vehicle, 'id') : requiredString(value, 'id'),
    warningReasons,
    warningSources: warningSources as OrderVehicleCandidate['warningSources'],
  };
};

/** Optional management fields are read only when the backend sends them. */
const readManagementProjection = (input: JsonRecord): Partial<OrderListItem> => {
  const projection: Partial<OrderListItem> = {};

  readOptionalManagementField(() => {
    if (!hasField(input, 'completion')) return;
    if (input.completion === null) {
      projection.completion = null;
      return;
    }
    const snapshot = input.completion;
    if (!isRecord(snapshot) || !isRecord(snapshot.driver) || !isRecord(snapshot.vehicle)) {
      throw invalidResponse('completion is invalid.');
    }
    const completedAt = requiredString(snapshot, 'completedAt');
    if (!Number.isFinite(Date.parse(completedAt))) throw invalidResponse('completion.completedAt is invalid.');
    const vehicle = snapshot.vehicle;
    projection.completion = {
      completedAt,
      driver: {
        id: requiredString(snapshot.driver, 'id'),
        name: firstString(snapshot.driver.name, snapshot.driver.fullName)
          ?? requiredString(snapshot.driver, 'name'),
      },
      shiftId: requiredString(snapshot, 'shiftId'),
      vehicle: {
        id: requiredString(vehicle, 'id'),
        boardNumber: requiredString(vehicle, 'boardNumber'),
        model: firstString(vehicle.model, vehicle.name) ?? requiredString(vehicle, 'name'),
        plateNumber: firstString(vehicle.plateNumber, vehicle.registrationNumber),
      },
    } satisfies OrderCompletionSnapshot;
  });

  readOptionalManagementField(() => {
    if (hasField(input, 'scheduledEndAt')) {
      projection.scheduledEndAt = nullableString(input, 'scheduledEndAt');
    }
  });
  readOptionalManagementField(() => {
    if (hasField(input, 'updatedAt')) {
      projection.updatedAt = requiredString(input, 'updatedAt');
    }
  });
  readOptionalManagementField(() => {
    // The workflow endpoint advances this field immediately, while tripStage
    // in the compact order projection can lag behind after the first step.
    // Only recognized workflow stages override tripStage: order-level values
    // such as "queue" are not driver trip stages.
    const tripStage = isTripStage(input.workflowStatus)
      ? input.workflowStatus
      : hasField(input, 'tripStage')
        ? input.tripStage
        : undefined;
    if (tripStage !== undefined) {
      projection.tripStage = tripStage === null ? null : readTripStage(tripStage);
    }
  });

  readOptionalManagementField(() => {
    if (!hasField(input, 'assignedVehicle')) return;
    if (input.assignedVehicle === null) {
      projection.assignedVehicle = null;
      return;
    }
    if (!isRecord(input.assignedVehicle)) {
      throw invalidResponse('assignedVehicle is invalid.');
    }
    const id = requiredString(input.assignedVehicle, 'id');
    const boardNumber = firstString(
      input.assignedVehicle.boardNumber,
      input.assignedVehicle.name,
      input.assignedVehicle.model,
    );
    if (!boardNumber) {
      throw invalidResponse('assignedVehicle display name is invalid.');
    }
    projection.assignedVehicle = {
      boardNumber,
      id,
      model: firstString(input.assignedVehicle.model, input.assignedVehicle.name) ?? boardNumber,
      plateNumber: firstString(
        input.assignedVehicle.plateNumber,
        input.assignedVehicle.registrationNumber,
      ),
    } satisfies OrderAssignedVehicle;
  });

  const activeShiftInput = hasField(input, 'activeVehicleShift')
    ? input.activeVehicleShift
    : input.activeShift;
  readOptionalManagementField(() => {
    if (activeShiftInput === undefined) return;
    if (activeShiftInput === null) {
      projection.activeVehicleShift = null;
      return;
    }
    if (!isRecord(activeShiftInput)) {
      throw invalidResponse('activeVehicleShift is invalid.');
    }
    const driver = isRecord(activeShiftInput.driver)
      ? activeShiftInput.driver
      : isRecord(input.currentDriver)
        ? input.currentDriver
        : null;
    // The backend may expose a shift without a driver in planned assignments.
    // In that case the board assignment remains valid; only driver context is omitted.
    if (!driver) return;
    projection.activeVehicleShift = {
      driver: {
        id: requiredString(driver, 'id'),
        name: firstString(driver.name, driver.fullName)
          ?? requiredString(driver, 'name'),
      },
      id: requiredString(activeShiftInput, 'id'),
      startedAt: requiredString(activeShiftInput, 'startedAt'),
    } satisfies OrderActiveVehicleShift;
  });

  const assignmentInput = hasField(input, 'assignment')
    ? input.assignment
    : input.activeAssignment;
  readOptionalManagementField(() => {
    if (assignmentInput === undefined) return;
    if (assignmentInput === null) {
      projection.assignment = null;
    } else if (isRecord(assignmentInput)) {
      projection.assignment = {
        assignedAt: requiredString(assignmentInput, 'assignedAt'),
        assignedBy: readActor(assignmentInput.assignedBy, 'assignment.assignedBy'),
        confirmationExpiresAt: nullableString(assignmentInput, 'confirmationExpiresAt'),
        id: requiredString(assignmentInput, 'id'),
        orderId: requiredString(assignmentInput, 'orderId'),
        plannedExecutorPaymentMinor: nullableNonNegativeInteger(
          assignmentInput.plannedExecutorPaymentMinor,
          'assignment.plannedExecutorPaymentMinor',
        ),
        status: readAssignmentStatus(assignmentInput.status),
        vehicleId: requiredString(assignmentInput, 'vehicleId'),
      } satisfies OrderVehicleAssignment;
    } else {
      throw invalidResponse('assignment is invalid.');
    }
  });

  readOptionalManagementField(() => {
    if (!hasField(input, 'financialPlan')) return;
    if (input.financialPlan === null) {
      projection.financialPlan = null;
    } else if (isRecord(input.financialPlan)) {
      projection.financialPlan = {
        companyRemainderMinor: nullableInteger(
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
  });

  readOptionalManagementField(() => {
    if (!hasField(input, 'attentionReasons')) return;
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
  });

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
  const base: OrderListItem = {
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
    // Preserve the server revision on list reads as well as detail reads.
    // Otherwise OrdersStore rejects every poll after caching a versioned detail.
    ...(hasField(input, 'version') ? { version: requiredPositiveInteger(input, 'version') } : {}),
  };
  // List rows only require the stable order fields above. Management context is
  // optional and some deployed endpoints omit individual nested properties
  // after an assignment. One incomplete optional block must never make the
  // entire logist queue unavailable; a detail read can still provide it later.
  try {
    const management = readManagementProjection(input);
    return {
      ...base,
      ...management,
      // Driver completion is first materialized in the detailed workflow
      // status. Treat that canonical terminal stage as completed immediately,
      // so the logist card moves from active work to completed work even if
      // the compact public status is one polling cycle behind.
      status: management.tripStage === 'completed' ? 'completed' : base.status,
    };
  } catch (cause) {
    if (cause instanceof ApiError && cause.code === 'ORDERS_RESPONSE_INVALID') {
      return base;
    }
    throw cause;
  }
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
  _operationTypesById: ReadonlyMap<string, OrderOperationType> | null,
): OrderHistoryValue => {
  if (value === null || typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value;
  }
  if (field === 'operationType' && isRecord(value)) {
    const code = requiredString(value, 'code');
    return normalizeOperationTypeCode(code, typeof value.name === 'string' ? value.name : undefined) ?? code;
  }
  if ((field === 'vehicleId' || field === 'assignedVehicle') && isRecord(value)) {
    return firstString(value.id, value.vehicleId, value.boardId)
      ?? (() => { throw invalidResponse(`history change ${field} vehicle id is invalid.`); })();
  }
  if (field === 'attentionReason' && isRecord(value)) {
    return firstString(value.code, value.summary, value.name)
      ?? (() => { throw invalidResponse('history attention reason is invalid.'); })();
  }
  throw invalidResponse(`history change ${field} value is invalid.`);
};

const readHistoryStatus = (value: unknown): OrderStatus => {
  if (value === 'created' || value === 'waiting_logist' || value === 'assigned' || value === 'in_progress' || value === 'completed' || value === 'cancelled') {
    return value;
  }
  // Some audit rows record workflow status instead of stable order status.
  if (value === 'draft' || value === 'queue' || value === 'reassignment' || value === 'rejected') {
    return 'waiting_logist';
  }
  if (value === 'not_started' || value === 'pending_driver' || value === 'scheduled' || value === 'confirmed') {
    return 'assigned';
  }
  if (value === 'departed_to_pickup' || value === 'arrived_pickup' || value === 'departed_to_destination') {
    return 'in_progress';
  }
  // Context for a historical card must not make the entire audit unavailable.
  return 'waiting_logist';
};

const readHistoryActor = (value: unknown): OrderHistoryActor => {
  if (!isRecord(value)) {
    return { id: 'system', name: 'Система', role: 'system' };
  }
  return {
    id: firstString(value.id, value.userId) ?? 'system',
    name: firstString(value.name, value.fullName, value.displayName) ?? 'Система',
    role: readActorRole(value.role),
  };
};

const readHistoryType = (value: unknown): OrderHistoryEventType => {
  if (value === 'created' || value === 'order.created' || value === 'order_created') return 'created';
  if (
    value === 'trip_stage_changed' ||
    value === 'order.trip_stage_changed' ||
    value === 'order_trip_stage_changed'
  ) {
    return 'trip_stage_changed';
  }
  if (value === 'status_changed' || value === 'order.status_changed' || value === 'order_status_changed') {
    return 'status_changed';
  }
  // `order.updated` and legacy update names share the same timeline card.
  return 'updated';
};

const readHistoryDisplayValue = (
  input: JsonRecord,
  side: 'after' | 'before',
  field: OrderHistoryField,
) => {
  const explicit = firstString(
    input[`${side}Display`],
    input[`${side}Label`],
    input[`${side}Name`],
  );
  const explicitSecondary = firstString(input[`${side}SecondaryDisplay`], input[`${side}Model`]);
  if (explicit) return { primary: explicit, secondary: explicitSecondary };
  if (field !== 'vehicleId' && field !== 'assignedVehicle') return null;
  const rawValue = input[side];
  if (!isRecord(rawValue)) return null;
  const primary = firstString(
    rawValue.plateNumber,
    rawValue.registrationNumber,
    rawValue.boardNumber,
    rawValue.name,
    rawValue.model,
  );
  return primary
    ? { primary, secondary: firstString(rawValue.model, rawValue.name) }
    : null;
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
  const field = rawField === 'operationTypeId'
    ? 'operationType'
    : historyFieldAliases[rawField] ?? rawField;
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
  const beforeDisplay = readHistoryDisplayValue(input, 'before', typedField);
  const afterDisplay = readHistoryDisplayValue(input, 'after', typedField);
  return {
    after: normalizeValue(input.after),
    ...(afterDisplay ? {
      afterDisplay: afterDisplay.primary,
      ...(afterDisplay.secondary ? { afterSecondaryDisplay: afterDisplay.secondary } : {}),
    } : {}),
    before: normalizeValue(input.before),
    ...(beforeDisplay ? {
      beforeDisplay: beforeDisplay.primary,
      ...(beforeDisplay.secondary ? { beforeSecondaryDisplay: beforeDisplay.secondary } : {}),
    } : {}),
    field: typedField,
  };
};

const readHistoryEntry = (
  input: unknown,
  operationTypesById: ReadonlyMap<string, OrderOperationType> | null,
): OrderHistoryEntry => {
  if (!isRecord(input)) throw invalidResponse('history entry is missing or invalid.');
  const changes = input.changes;
  if (!Array.isArray(changes)) throw invalidResponse('history changes are missing or invalid.');
  const versionBefore = nullablePositiveInteger(input, 'versionBefore');
  const versionAfter = nullablePositiveInteger(input, 'versionAfter');
  return {
    actor: readHistoryActor(input.actor),
    // Keep an event visible when an older server record contains an internal
    // auxiliary field unknown to mobile. Its summary still explains the
    // operation; all recognized changes remain fully rendered.
    changes: changes.flatMap((change) => {
      try {
        return [readHistoryChange(change, operationTypesById)];
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === 'ORDERS_RESPONSE_INVALID') {
          return [];
        }
        throw cause;
      }
    }),
    id: requiredString(input, 'id'),
    occurredAt: requiredString(input, 'occurredAt'),
    orderId: requiredString(input, 'orderId'),
    statusAtChange: readHistoryStatus(input.statusAtChange),
    summary: typeof input.summary === 'string' ? input.summary : '',
    type: readHistoryType(input.type),
    version: versionAfter,
    versionAfter,
    versionBefore,
  };
};

const includesOperationTypeIdChange = (entry: unknown) =>
  isRecord(entry) &&
  Array.isArray(entry.changes) &&
  entry.changes.some((change) => isRecord(change) && change.field === 'operationTypeId');

const createUpdateIdempotencyKey = (orderId: string) =>
  `mobile-orders-update-${orderId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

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

const readTerminalPageEnvelope = (
  response: unknown,
): TerminalOrdersPage | null => {
  // A legacy server that ignores status/cursor returns the old bare list.
  // Treat only that known shape as "pagination unsupported"; every other
  // malformed shape remains a hard contract error.
  if (Array.isArray(response)) return null;
  if (!isRecord(response) || !Array.isArray(response.data)) {
    throw invalidResponse('terminal orders page is missing or invalid.');
  }
  if (!isRecord(response.meta)) return null;

  const { hasMore, nextCursor, requestId, totalCount } = response.meta;
  const hasPaginationMetadata = Object.hasOwn(response.meta, 'hasMore')
    || Object.hasOwn(response.meta, 'nextCursor')
    || Object.hasOwn(response.meta, 'totalCount');
  if (!hasPaginationMetadata) return null;
  if (
    typeof requestId !== 'string'
    || requestId.trim().length === 0
    || typeof hasMore !== 'boolean'
    || (nextCursor !== null && typeof nextCursor !== 'string')
    || !Number.isSafeInteger(totalCount)
    || (totalCount as number) < 0
  ) {
    throw invalidResponse('terminal orders pagination metadata is invalid.');
  }
  if (hasMore && (typeof nextCursor !== 'string' || nextCursor.trim().length === 0)) {
    throw invalidResponse('terminal orders next cursor is missing.');
  }
  if (!hasMore && nextCursor !== null) {
    throw invalidResponse('terminal orders next cursor must be null on the last page.');
  }

  const items = response.data.map(readListItem);
  if ((totalCount as number) < items.length) {
    throw invalidResponse('terminal orders total count is smaller than the page.');
  }
  return {
    hasMore,
    items,
    nextCursor: nextCursor as string | null,
    totalCount: totalCount as number,
  };
};

const canUseLegacyListFallback = (error: unknown) =>
  error instanceof ApiError && [400, 404, 422].includes(error.status ?? 0);

/**
 * Server adapter for dispatcher and admin order views.  It deliberately has no
 * UI state: auth/refresh/error normalization stays in ApiTransport, while this
 * class owns the order-contract mapping and operation-type lookup.
 */
export class HttpOrdersService implements OrdersService {
  readonly pollingIntervalMs = 30_000;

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

  async listOperationalOrders(options: { signal?: AbortSignal } = {}): Promise<OrderListItem[]> {
    try {
      const response = await this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: '/api/v1/orders',
        query: { lifecycle: 'operational' },
        signal: options.signal,
      });
      if (!Array.isArray(response)) throw invalidResponse('orders list is missing or invalid.');
      return response
        .map(readListItem)
        .filter((order) => !isTerminalOrderStatus(order.status))
        .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
    } catch (error) {
      if (!canUseLegacyListFallback(error)) throw error;
      return (await this.listOrders()).filter((order) => !isTerminalOrderStatus(order.status));
    }
  }

  async listTerminalOrdersPage({
    cursor = null,
    limit = 50,
    search = '',
    signal,
    status,
  }: TerminalOrdersPageRequestOptions): Promise<TerminalOrdersPage> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    try {
      const response = await this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: '/api/v1/orders',
        query: {
          cursor: cursor || undefined,
          limit: safeLimit,
          search: search.trim() || undefined,
          status,
        },
        responseMode: 'envelope',
        signal,
      });
      const page = readTerminalPageEnvelope(response);
      if (page) {
        if (page.items.some((order) => order.status !== status)) {
          throw invalidResponse('terminal orders page contains another status.');
        }
        return page;
      }
    } catch (error) {
      if (!canUseLegacyListFallback(error)) throw error;
    }

    // Compatibility mode for the legacy unpaged endpoint. It deliberately
    // returns one virtualized client page and must not be treated as proof that
    // the backend R05 contract is implemented.
    const items = sortTerminalOrders((await this.listOrders()).filter(
      (order) => order.status === status && matchesOrderSearch(order, search),
    ));
    return {
      hasMore: false,
      items,
      nextCursor: null,
      totalCount: items.length,
    };
  }

  async listOperationTypes(): Promise<OrderOperationTypeOption[]> {
    const directory = await this.getOperationTypeDirectory();
    return directory.options.map((option) => ({ ...option }));
  }

  async listVehicleCandidates(
    orderId: string,
    durationMinutes?: number,
  ): Promise<readonly OrderVehicleCandidate[]> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/logist/orders/${encodeURIComponent(orderId)}/vehicle-candidates`,
      query: durationMinutes && durationMinutes > 0 ? { durationMinutes } : undefined,
    });
    const candidates = Array.isArray(response)
      ? response
      : isRecord(response) && Array.isArray(response.candidates)
        ? response.candidates
        : isRecord(response) && Array.isArray(response.items)
          ? response.items
          : isRecord(response) && Array.isArray(response.data)
            ? response.data
            : null;
    if (!candidates) throw invalidResponse('vehicle candidates are missing or invalid.');
    return candidates.map((item, index) => readVehicleCandidate(item, index));
  }

  async getOrder(orderId: string): Promise<OrderDetail> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/orders/${encodeURIComponent(orderId)}`,
    });
    return readOrder(response);
  }

  async listOrderHistory(
    orderId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<OrderHistoryEntry[]> {
    const page = await this.listOrderHistoryPage(orderId, options);
    return page.items;
  }

  async listOrderHistoryPage(
    orderId: string,
    options: OrderHistoryPageRequestOptions = {},
  ): Promise<OrderHistoryPage> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      maxResponseBytes: 2_000_000,
      method: 'GET',
      path: `/api/v1/orders/${encodeURIComponent(orderId)}/history`,
      ...(options.cursor || options.limit !== undefined
        ? {
            query: {
              ...(options.cursor ? { cursor: options.cursor } : {}),
              ...(options.limit !== undefined ? { limit: options.limit } : {}),
            },
          }
        : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    // The documented HTTP contract returns an envelope with `data`, while
    // older staging builds returned the array directly. Accept both shapes so
    // history remains available across deployed API versions.
    const entries = Array.isArray(response)
      ? response
      : isRecord(response) && Array.isArray(response.data)
        ? response.data
        : isRecord(response) && Array.isArray(response.items)
          ? response.items
          : null;
    if (!entries) throw invalidResponse('order history is missing or invalid.');
    // Read the directory only when needed: the server currently emits
    // operationTypeId in some audit changes, while mobile presents canonical
    // operation codes.
    const directory = entries.some(includesOperationTypeIdChange)
      ? await this.getOperationTypeDirectory().catch(() => null)
      : null;
    const meta = isRecord(response) && isRecord(response.meta)
      ? response.meta
      : null;
    const hasMore = meta?.hasMore;
    const nextCursor = meta?.nextCursor;
    if (
      (hasMore !== undefined || nextCursor !== undefined)
      && (typeof hasMore !== 'boolean'
        || (nextCursor !== null && typeof nextCursor !== 'string')
        || (hasMore && (typeof nextCursor !== 'string' || nextCursor.length === 0))
        || (!hasMore && nextCursor !== null))
    ) {
      throw invalidResponse('order history pagination metadata is invalid.');
    }
    return {
      hasMore: hasMore === true,
      items: entries.map((entry) => readHistoryEntry(entry, directory?.codesById ?? null)).sort((left, right) =>
        Date.parse(right.occurredAt) - Date.parse(left.occurredAt) ||
        (right.versionAfter ?? 0) - (left.versionAfter ?? 0)),
      nextCursor: typeof nextCursor === 'string' ? nextCursor : null,
    };
  }

  async createOrder(input: CreateOrderInput): Promise<OrderDetail> {
    assertMutationInput(input);
    if (!input.idempotencyKey.trim()) {
      throw invalidInput('Для створення замовлення потрібен ключ ідемпотентності.');
    }
    const operationTypeId = await this.getOperationTypeId(input.operationType);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: this.toMutationBody(input, operationTypeId),
      idempotencyKey: input.idempotencyKey,
      method: 'POST',
      path: '/api/v1/orders',
    });
    return readOrder(response);
  }

  async assignVehicle(orderId: string, input: AssignVehicleInput): Promise<OrderDetail> {
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw invalidInput('Версія замовлення має бути вказана коректно.');
    }
    if (!input.idempotencyKey.trim() || !input.assignedVehicle.id.trim()) {
      throw invalidInput('Для призначення потрібно вказати борт і ключ команди.');
    }
    if (!Number.isInteger(input.durationMinutes) || (input.durationMinutes ?? 0) < 1) {
      throw invalidInput('Тривалість замовлення має бути вказана коректно.');
    }
    const plannedExecutorPaymentMinor = input.plannedExecutorPaymentMinor ?? null;
    if (plannedExecutorPaymentMinor === null || !Number.isInteger(plannedExecutorPaymentMinor) || plannedExecutorPaymentMinor < 1) {
      throw invalidInput('Планова виплата виконавцю має бути вказана коректно.');
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        durationMinutes: input.durationMinutes,
        expectedVersion: input.expectedVersion,
        plannedExecutorPaymentMinor,
        vehicleId: input.assignedVehicle.id,
      },
      idempotencyKey: input.idempotencyKey,
      method: 'POST',
      path: `/api/v1/logist/orders/${encodeURIComponent(orderId)}/assignments`,
    });
    return this.readAssignmentMutationResult(orderId, response, input);
  }

  async reassignVehicle(orderId: string, input: ReassignVehicleInput): Promise<OrderDetail> {
    if (!input.reason.trim()) {
      throw invalidInput('Причина переназначення має бути вказана.');
    }
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw invalidInput('Версія замовлення має бути вказана коректно.');
    }
    if (!input.idempotencyKey.trim() || !input.assignedVehicle.id.trim()) {
      throw invalidInput('Для переназначення потрібно вказати борт і ключ команди.');
    }
    if (!Number.isInteger(input.durationMinutes) || (input.durationMinutes ?? 0) < 1) {
      throw invalidInput('Тривалість замовлення має бути вказана коректно.');
    }
    const plannedExecutorPaymentMinor = input.plannedExecutorPaymentMinor ?? null;
    if (plannedExecutorPaymentMinor === null || !Number.isInteger(plannedExecutorPaymentMinor) || plannedExecutorPaymentMinor < 1) {
      throw invalidInput('Планова виплата виконавцю має бути вказана коректно.');
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        durationMinutes: input.durationMinutes,
        expectedVersion: input.expectedVersion,
        plannedExecutorPaymentMinor,
        reason: input.reason.trim(),
        vehicleId: input.assignedVehicle.id,
      },
      idempotencyKey: input.idempotencyKey,
      method: 'POST',
      path: `/api/v1/logist/orders/${encodeURIComponent(orderId)}/assignments/reassign`,
    });
    return this.readAssignmentMutationResult(orderId, response, input);
  }

  async cancelOrder(orderId: string, input: OrderCommandInput): Promise<OrderDetail> {
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw invalidInput('Версія замовлення має бути вказана коректно.');
    }
    if (!input.idempotencyKey.trim()) {
      throw invalidInput('Для скасування замовлення потрібен ключ ідемпотентності.');
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: input.idempotencyKey,
      method: 'POST',
      path: `/api/v1/orders/${encodeURIComponent(orderId)}/cancel`,
    });
    return readOrder(response);
  }

  async cancelPendingUrgentAssignment(
    orderId: string,
    input: PendingUrgentAssignmentInput,
  ): Promise<OrderDetail> {
    return this.sendUrgentAssignmentCommand(orderId, 'cancel-pending', input);
  }

  async confirmAssignmentReview(
    orderId: string,
    input: OrderCommandInput,
  ): Promise<OrderDetail> {
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw invalidInput('Версія замовлення має бути вказана коректно.');
    }
    if (!input.idempotencyKey.trim()) {
      throw invalidInput('Для перевірки призначення потрібен ключ ідемпотентності.');
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: input.idempotencyKey,
      method: 'POST',
      path: `/api/v1/logist/orders/${encodeURIComponent(orderId)}/assignments/confirm-review`,
    });
    return readOrder(response);
  }

  async reportInProgressProblem(
    _orderId: string,
    _input: OrderCommandInput,
  ): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію проблеми виконання ще не підключено.' });
  }

  async timeoutPendingUrgentAssignment(
    orderId: string,
    input: PendingUrgentAssignmentInput,
  ): Promise<OrderDetail> {
    return this.sendUrgentAssignmentCommand(orderId, 'timeout', input);
  }

  private async sendUrgentAssignmentCommand(
    orderId: string,
    command: 'cancel-pending' | 'timeout',
    input: PendingUrgentAssignmentInput,
  ) {
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw invalidInput('Версія замовлення має бути вказана коректно.');
    }
    if (!input.idempotencyKey.trim()) {
      throw invalidInput('Для команди очікування потрібен ключ ідемпотентності.');
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: input.idempotencyKey,
      method: 'POST',
      path: `/api/v1/logist/orders/${encodeURIComponent(orderId)}/assignments/${command}`,
    });

    // Some deployed backend versions acknowledge this command with an empty
    // body or a small command result instead of the complete Order DTO. The
    // command may already be committed in that case, so read the canonical
    // order before reporting a client-side parsing error. This lets the work
    // card leave "Очікує підтвердження" immediately after a timeout.
    try {
      return readOrder(response);
    } catch (cause) {
      if (
        cause instanceof ApiError
        && cause.code === 'ORDERS_RESPONSE_INVALID'
      ) {
        return this.getOrder(orderId);
      }
      throw cause;
    }
  }

  async updateOrder(orderId: string, input: UpdateOrderInput): Promise<OrderDetail> {
    assertMutationInput(input);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw invalidInput('Версія замовлення має бути вказана коректно.');
    }
    const directory = await this.getOperationTypeDirectory();
    let operationTypeId = directory.ids.get(input.operationType);
    if (!operationTypeId) {
      // An inactive type may only be retained on the order that already owns it.
      const current = await this.transport.request<unknown>({
        authenticated: true, method: 'GET', path: `/api/v1/orders/${encodeURIComponent(orderId)}`,
      });
      if (isRecord(current) && readOperationType(current.operationType) === input.operationType
        && isRecord(current.operationType)) {
        operationTypeId = requiredString(current.operationType, 'id');
      }
    }
    if (!operationTypeId) operationTypeId = await this.getOperationTypeId(input.operationType);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { ...this.toMutationBody(input, operationTypeId), expectedVersion: input.expectedVersion },
      idempotencyKey: createUpdateIdempotencyKey(orderId),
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
      codesById.set(candidate.id, candidate.code);
      if (item.isActive === false) return;
      ids.set(candidate.code, candidate.id);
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

  /**
   * Assignment commands are already committed when their success response is
   * received. Some deployed backend versions return only an acknowledgement or
   * assignment fragment here, while GET /orders/:id exposes the complete
   * management projection. Prefer a complete response, then load that
   * canonical projection without treating a successful assignment as failed.
   */
  private async readAssignmentMutationResult(
    orderId: string,
    response: unknown,
    input: AssignVehicleInput,
  ): Promise<OrderDetail> {
    const validateCommittedOrder = (order: OrderDetail) => {
      if (
        order.id !== orderId
        || order.status !== 'assigned'
        || order.assignment?.vehicleId !== input.assignedVehicle.id
        || !['scheduled', 'pending_driver', 'confirmed'].includes(order.assignment.status)
      ) {
        throw invalidResponse('assignment response does not contain the committed board.');
      }
      return {
        ...order,
        activeVehicleShift: order.activeVehicleShift ?? input.activeVehicleShift,
        assignedVehicle: order.assignedVehicle ?? input.assignedVehicle,
        assignment: {
          ...order.assignment,
          plannedExecutorPaymentMinor:
            order.assignment.plannedExecutorPaymentMinor
            ?? input.plannedExecutorPaymentMinor
            ?? null,
        },
      } satisfies OrderDetail;
    };

    const readCommittedOrder = (candidate: unknown) =>
      validateCommittedOrder(readOrder(candidate));

    try {
      const responseOrder = isRecord(response) && hasField(response, 'order')
        ? response.order
        : response;
      return readCommittedOrder(responseOrder);
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.code === 'ORDERS_RESPONSE_INVALID'
      ) {
        return validateCommittedOrder(await this.getOrder(orderId));
      }
      throw cause;
    }
  }
}
