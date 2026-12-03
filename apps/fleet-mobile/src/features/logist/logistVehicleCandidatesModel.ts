import type { DriverShift, FleetUser, Vehicle } from '@project-fleet/shared';

import type { OrderListItem, OrderVehicleCandidate } from '@/services/orders/ordersModel';

export type LogistVehicleCandidateAvailability =
  | 'available'
  | 'warning'
  | 'unavailable';

export type LogistVehicleWarningSource =
  | 'previous_order'
  | 'next_order';

export interface LogistVehicleCandidate {
  activeShift: DriverShift | null;
  availability: LogistVehicleCandidateAvailability;
  blockingOrder: OrderListItem | null;
  currentDriver: FleetUser | null;
  nextOrder: OrderListItem | null;
  previousOrder: OrderListItem | null;
  reason: string | null;
  vehicle: Vehicle;
  warningReasons: readonly string[];
  warningSources: readonly LogistVehicleWarningSource[];
  windowEndAt: string;
  windowStartAt: string;
}

const SAFE_TURNAROUND_MINUTES = 30;
const activeOrderStatuses = new Set(['assigned', 'in_progress']);

const orderEndAt = (order: OrderListItem) =>
  order.scheduledEndAt ?? order.scheduledAt;

const toMilliseconds = (value: string) => new Date(value).getTime();

const toIso = (value: number) => new Date(value).toISOString();

const getMinutesBetween = (from: string, to: string) => {
  const minutes = Math.round((toMilliseconds(to) - toMilliseconds(from)) / 60_000);
  return Number.isFinite(minutes) ? Math.max(0, minutes) : null;
};

const availabilityRank: Record<LogistVehicleCandidateAvailability, number> = {
  available: 0,
  warning: 1,
  unavailable: 2,
};
const operationalStatusLabel: Record<Vehicle['operationalStatus'], string> = {
  inactive: 'неактивний',
  ready: 'готовий',
  repair: 'ремонт',
  sanitation: 'обробка',
};

/**
 * The candidate endpoint returns stable machine-readable blocker codes. Keep
 * them at the transport boundary, but never expose them as card copy.
 */
const candidateBlockedReasonLabels: Record<string, string> = {
  active_order_conflict: 'Перетин з іншим призначенням',
  assignment_conflict: 'Перетин з іншим призначенням',
  no_active_driver: 'Немає активного водія на борту',
  no_active_shift: 'Немає активної зміни на борту',
  service_class_mismatch: 'Клас борта не відповідає класу замовлення',
  slot_unavailable: 'Немає вільного інтервалу для цього замовлення',
  vehicle_inactive: 'Борт неактивний',
  vehicle_not_ready: 'Борт зараз не готовий до роботи',
  vehicle_under_maintenance: 'Борт перебуває в ремонті',
};

export const getCandidateBlockedReasonLabel = (reason: string | null) => {
  if (!reason) return null;
  const normalized = reason.trim().toLowerCase();
  if (!normalized) return null;
  if (candidateBlockedReasonLabels[normalized]) {
    return candidateBlockedReasonLabels[normalized];
  }
  // Preserve an already localized server explanation, but never show an
  // unknown implementation token such as `some_new_backend_code` to a logist.
  return /^[a-z][a-z0-9_]*$/.test(normalized)
    ? 'Борт недоступний для цього замовлення'
    : reason.trim();
};

export const getVehicleServiceClass = (vehicle: Vehicle) =>
  vehicle.supportsXl ? 'vip' as const : 'standard' as const;

const mapTechnicalStatus = (status: string, availability: LogistVehicleCandidateAvailability): Vehicle['operationalStatus'] => {
  if (availability === 'unavailable' && /maintenance|repair|breakdown|inactive/i.test(status)) {
    return /inactive/i.test(status) ? 'inactive' : 'repair';
  }
  if (/sanitation|clean/i.test(status)) return 'sanitation';
  if (/inactive/i.test(status)) return 'inactive';
  if (/maintenance|repair|breakdown/i.test(status)) return 'repair';
  return 'ready';
};

const mapAdjacentOrder = (
  order: OrderVehicleCandidate['previousOrder'],
  template: OrderListItem,
): OrderListItem | null => order
  ? {
      ...template,
      id: order.id,
      orderNumber: order.orderNumber,
      scheduledAt: order.scheduledAt,
      scheduledEndAt: order.scheduledEndAt,
      status: 'assigned',
    }
  : null;

/**
 * `warningReasons` are backend machine codes. Keep those codes in the model
 * for diagnostics, but turn them into the operational Ukrainian copy shown on
 * the candidate card.
 */
const getCandidateWarningCopy = (
  candidate: OrderVehicleCandidate,
  targetEndAt: string,
  targetStartAt: string,
) => candidate.warningReasons.map((reason) => {
  if (reason === 'short_turnaround_before') {
    const previousEndAt = candidate.previousOrder?.scheduledEndAt;
    const minutes = previousEndAt ? getMinutesBetween(previousEndAt, targetStartAt) : null;
    return minutes === null
      ? 'Недостатній запас після попереднього рейсу'
      : `Після попереднього рейсу залишається лише ${minutes} хв запасу`;
  }
  if (reason === 'short_turnaround_after') {
    const nextStartAt = candidate.nextOrder?.scheduledAt;
    const minutes = nextStartAt ? getMinutesBetween(targetEndAt, nextStartAt) : null;
    return minutes === null
      ? 'Недостатній запас до наступного рейсу'
      : `До наступного рейсу залишається лише ${minutes} хв`;
  }
  return 'Потрібно перевірити інтервал між замовленнями';
}).join('. ');

/** Maps the backend candidate projection to the existing card model. */
export const mapHttpLogistVehicleCandidates = (
  candidates: readonly OrderVehicleCandidate[],
  order: OrderListItem,
  durationMinutes?: number,
): LogistVehicleCandidate[] => candidates.map((candidate) => {
  const activeShift = candidate.activeShift
    ? {
        driverId: candidate.activeShift.driverId ?? '',
        endedAt: null,
        endedByUserId: null,
        endReason: null,
        id: candidate.activeShift.id,
        startedAt: candidate.activeShift.startedAt,
        status: 'active' as const,
        vehicleId: candidate.vehicleId,
      }
    : null;
  const currentDriver = activeShift && candidate.activeShift?.driverId && candidate.activeShift.driverName
    ? {
        fullName: candidate.activeShift.driverName,
        id: candidate.activeShift.driverId,
        isActive: true,
        lastVehicleId: candidate.vehicleId,
      role: 'driver' as const,
    }
    : null;
  const availability = candidate.availability;
  // The wizard duration overrides the previously saved order interval.
  const fallbackEndAt = durationMinutes && durationMinutes > 0
    ? toIso(toMilliseconds(order.scheduledAt) + durationMinutes * 60_000)
    : order.scheduledEndAt ?? order.scheduledAt;
  const warningCopy = getCandidateWarningCopy(candidate, fallbackEndAt, order.scheduledAt);
  return {
    activeShift,
    availability,
    blockingOrder: null,
    currentDriver,
    nextOrder: mapAdjacentOrder(candidate.nextOrder, order),
    previousOrder: mapAdjacentOrder(candidate.previousOrder, order),
    reason: getCandidateBlockedReasonLabel(candidate.blockedReason)
      ?? (warningCopy || null),
    vehicle: {
      assignedDriverId: currentDriver?.id ?? null,
      boardNumber: candidate.boardNumber,
      id: candidate.vehicleId,
      model: candidate.model,
      operationalStatus: mapTechnicalStatus(candidate.technicalStatus ?? '', availability),
      plateNumber: candidate.plateNumber ?? '—',
      supportsStandard: true,
      supportsXl: candidate.serviceClass === 'vip',
    },
    warningReasons: candidate.warningReasons,
    warningSources: candidate.warningSources,
    windowEndAt: candidate.freeInterval?.endAt ?? candidate.nextOrder?.scheduledAt ?? fallbackEndAt,
    windowStartAt: candidate.freeInterval?.startAt ?? candidate.previousOrder?.scheduledEndAt ?? order.scheduledAt,
  };
});

export const getCandidateWindowDurationMinutes = (
  candidate: Pick<LogistVehicleCandidate, 'windowEndAt' | 'windowStartAt'>,
) => Math.max(0, Math.round(
  (toMilliseconds(candidate.windowEndAt) - toMilliseconds(candidate.windowStartAt)) / 60_000,
));

/** A missing interval is meaningful: the board has no neighboring orders. */
export const hasCandidateNeighborOrders = (
  candidate: Pick<LogistVehicleCandidate, 'previousOrder' | 'nextOrder'>,
) => Boolean(candidate.previousOrder || candidate.nextOrder);

export const getCandidateAvailabilityLabel = (
  candidate: Pick<LogistVehicleCandidate, 'availability' | 'previousOrder' | 'nextOrder'>,
) => candidate.availability === 'unavailable'
  ? 'Недоступний борт'
  : hasCandidateNeighborOrders(candidate)
    ? 'Наступний інтервал'
    : 'Вільний на весь період';

/**
 * The mock board screen needs stable visual examples for every availability
 * group even when a dispatcher creates an order for a different time.
 * Production never receives these projections: it uses only actual orders.
 */
export const buildMockLogistAvailabilityOrders = ({
  estimatedEndAt,
  order,
  vehicleIds,
}: {
  estimatedEndAt: string;
  order: OrderListItem;
  vehicleIds?: readonly string[];
}): OrderListItem[] => {
  const targetStart = toMilliseconds(order.scheduledAt);
  const targetEnd = toMilliseconds(estimatedEndAt);
  const demoVehicleIds = vehicleIds?.length
    ? vehicleIds
    : ['logist-demo-vehicle-04', 'logist-demo-vehicle-05', 'logist-demo-vehicle-06'];
  const createDemoOrder = ({
    boardNumber,
    id,
    orderNumber,
    scheduledAt,
    scheduledEndAt,
    vehicleId,
  }: {
    boardNumber: string;
    id: string;
    orderNumber: string;
    scheduledAt: string;
    scheduledEndAt: string;
    vehicleId: string;
  }): OrderListItem => ({
    ...order,
    assignedVehicle: {
      boardNumber,
      id: vehicleId,
      model: 'VIP',
      plateNumber: null,
    },
    id,
    orderNumber,
    priority: 'planned',
    scheduledAt,
    scheduledEndAt,
    status: 'assigned',
    tripStage: 'not_started',
  });

  return demoVehicleIds.flatMap((vehicleId, index) => {
    const boardNumber = `Борт ${String(index + 1).padStart(2, '0')}`;
    const regularOrders = [
      createDemoOrder({
        boardNumber,
        id: `${order.id}-mock-previous-${vehicleId}`,
        orderNumber: `PF-2026-${String(1240 + index).padStart(5, '0')}`,
        scheduledAt: toIso(targetStart - 180 * 60_000),
        scheduledEndAt: toIso(targetStart - 90 * 60_000),
        vehicleId,
      }),
      createDemoOrder({
        boardNumber,
        id: `${order.id}-mock-next-${vehicleId}`,
        orderNumber: `PF-2026-${String(1250 + index).padStart(5, '0')}`,
        scheduledAt: toIso(targetEnd + 90 * 60_000),
        scheduledEndAt: toIso(targetEnd + 180 * 60_000),
        vehicleId,
      }),
    ];

    if (vehicleId === 'logist-demo-vehicle-04') {
      regularOrders[0] = createDemoOrder({
        boardNumber: 'Борт 04',
        id: `${order.id}-mock-warning-before`,
        orderNumber: 'PF-2026-01240',
        scheduledAt: toIso(targetStart - 105 * 60_000),
        scheduledEndAt: toIso(targetStart - 15 * 60_000),
        vehicleId,
      });
    }
    if (vehicleId === 'logist-demo-vehicle-05') {
      regularOrders[1] = createDemoOrder({
        boardNumber: 'Борт 05',
        id: `${order.id}-mock-warning-after`,
        orderNumber: 'PF-2026-01251',
        scheduledAt: toIso(targetEnd + 15 * 60_000),
        scheduledEndAt: toIso(targetEnd + 105 * 60_000),
        vehicleId,
      });
    }
    if (vehicleId === 'logist-demo-vehicle-06') {
      regularOrders[0] = createDemoOrder({
        boardNumber: 'Борт 06',
        id: `${order.id}-mock-warning-before-and-after`,
        orderNumber: 'PF-2026-01244',
        scheduledAt: toIso(targetStart - 105 * 60_000),
        scheduledEndAt: toIso(targetStart - 15 * 60_000),
        vehicleId,
      });
      regularOrders[1] = createDemoOrder({
        boardNumber: 'Борт 06',
        id: `${order.id}-mock-warning-after-and-before`,
        orderNumber: 'PF-2026-01252',
        scheduledAt: toIso(targetEnd + 15 * 60_000),
        scheduledEndAt: toIso(targetEnd + 105 * 60_000),
        vehicleId,
      });
    }
    return regularOrders;
  });
};

export const buildLogistVehicleCandidates = ({
  estimatedEndAt,
  order,
  orders,
  shifts,
  users,
  vehicles,
}: {
  estimatedEndAt: string;
  order: OrderListItem;
  orders: readonly OrderListItem[];
  shifts: readonly DriverShift[];
  users: readonly FleetUser[];
  vehicles: readonly Vehicle[];
}): LogistVehicleCandidate[] => {
  const targetStart = toMilliseconds(order.scheduledAt);
  const targetEnd = toMilliseconds(estimatedEndAt);

  return vehicles
    .map((vehicle) => {
      const activeShift = shifts.find(
        (shift) => shift.vehicleId === vehicle.id && shift.status === 'active',
      ) ?? null;
      const currentDriver = activeShift
        ? users.find((user) => user.id === activeShift.driverId) ?? null
        : null;
      const vehicleOrders = orders
        .filter(
          (candidate) =>
            candidate.id !== order.id &&
            candidate.assignedVehicle?.id === vehicle.id &&
            activeOrderStatuses.has(candidate.status),
        )
        .sort((left, right) => toMilliseconds(left.scheduledAt) - toMilliseconds(right.scheduledAt));
      const overlappingOrder = vehicleOrders.find((candidate) => {
        const candidateStart = toMilliseconds(candidate.scheduledAt);
        const candidateEnd = toMilliseconds(orderEndAt(candidate));
        return candidateStart < targetEnd && candidateEnd > targetStart;
      }) ?? null;
      const previousOrder = vehicleOrders
        .filter((candidate) => toMilliseconds(orderEndAt(candidate)) <= targetStart)
        .at(-1) ?? null;
      const nextOrder = vehicleOrders.find(
        (candidate) => toMilliseconds(candidate.scheduledAt) >= targetEnd,
      ) ?? null;
      const windowStartAt = previousOrder ? orderEndAt(previousOrder) : order.scheduledAt;
      const windowEndAt = nextOrder ? nextOrder.scheduledAt : estimatedEndAt;

      const base = {
        activeShift,
        blockingOrder: overlappingOrder,
        currentDriver,
        nextOrder,
        previousOrder,
        vehicle,
        windowEndAt,
        windowStartAt,
      };

      if (vehicle.operationalStatus !== 'ready') {
        return {
          ...base,
          availability: 'unavailable' as const,
          reason: `Технічний стан: ${operationalStatusLabel[vehicle.operationalStatus]}`,
          warningReasons: [],
          warningSources: [],
        };
      }
      if (order.serviceClass === 'vip' && !vehicle.supportsXl) {
        return {
          ...base,
          availability: 'unavailable' as const,
          reason: 'Борт не відповідає класу VIP',
          warningReasons: [],
          warningSources: [],
        };
      }
      if (order.priority === 'urgent' && (!activeShift || !currentDriver)) {
        return {
          ...base,
          availability: 'unavailable' as const,
          reason: 'Немає активного водія для термінового замовлення',
          warningReasons: [],
          warningSources: [],
        };
      }
      if (overlappingOrder) {
        return {
          ...base,
          availability: 'unavailable' as const,
          reason: `Перетин із замовленням ${overlappingOrder.orderNumber}`,
          warningReasons: [],
          warningSources: [],
        };
      }

      const warningReasons: string[] = [];
      const warningSources: LogistVehicleWarningSource[] = [];
      if (previousOrder) {
        const beforeMinutes = Math.round(
          (targetStart - toMilliseconds(orderEndAt(previousOrder))) / 60_000,
        );
        if (beforeMinutes < SAFE_TURNAROUND_MINUTES) {
          warningReasons.push(
            `Після попереднього рейсу залишається лише ${beforeMinutes} хв запасу`,
          );
          warningSources.push('previous_order');
        }
      }
      if (nextOrder) {
        const afterMinutes = Math.round(
          (toMilliseconds(nextOrder.scheduledAt) - targetEnd) / 60_000,
        );
        if (afterMinutes < SAFE_TURNAROUND_MINUTES) {
          warningReasons.push(
            `До наступного рейсу залишається лише ${afterMinutes} хв`,
          );
          warningSources.push('next_order');
        }
      }

      return {
        ...base,
        availability: warningReasons.length > 0 ? 'warning' as const : 'available' as const,
        reason: warningReasons.length > 0 ? warningReasons.join('. ') : null,
        warningReasons,
        warningSources,
      };
    })
    .sort((left, right) => availabilityRank[left.availability] - availabilityRank[right.availability]);
};
