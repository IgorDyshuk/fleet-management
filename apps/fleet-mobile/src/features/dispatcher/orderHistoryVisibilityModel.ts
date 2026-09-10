import type {
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryField,
  OrderHistoryValue,
} from '../../services/orders/ordersModel.ts';

const conditionFields = new Set<OrderHistoryField>([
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
]);

export const isSameHistoryValue = (left: OrderHistoryValue, right: OrderHistoryValue) => {
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => value === right[index]);
  }
  return left === right;
};

export const isVehicleHistoryField = (field: OrderHistoryField) =>
  field === 'assignedVehicle' || field === 'vehicleId';

export const formatVehicleHistoryValue = (
  change: OrderHistoryChange,
  side: 'before' | 'after',
  vehicleLabels: Readonly<Record<string, VehicleHistoryLabel>> = {},
) => {
  return getVehicleHistoryPresentation(change, side, vehicleLabels).primary;
};

export interface VehicleHistoryLabel {
  primary: string;
  secondary?: string;
}

/**
 * A lightweight projection used to enrich historical vehicle ids. The audit
 * record remains the source of truth; this merely lets older HTTP history
 * entries render a human-readable board on both sides of a reassignment.
 */
export interface VehicleHistoryLabelSource {
  id: string;
  name: string;
  registrationNumber: string;
}

export const buildVehicleHistoryLabels = (
  vehicles: readonly VehicleHistoryLabelSource[],
): Record<string, VehicleHistoryLabel> => Object.fromEntries(
  vehicles.map((vehicle) => [vehicle.id, {
    primary: vehicle.registrationNumber,
    secondary: vehicle.name || undefined,
  }]),
);

const vehicleUuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Returns historical board ids that still need a display projection. Older
 * audit records can contain only UUIDs, even when the current vehicle list
 * does not contain the board anymore.
 */
export const getVehicleHistoryIds = (
  entries: readonly OrderHistoryEntry[],
) => {
  const ids = new Set<string>();
  for (const entry of entries) {
    for (const change of entry.changes) {
      if (!isVehicleHistoryField(change.field)) continue;
      for (const value of [change.before, change.after]) {
        if (typeof value === 'string' && vehicleUuidPattern.test(value)) {
          ids.add(value);
        }
      }
    }
  }
  return [...ids];
};

export const getVehicleHistoryPresentation = (
  change: OrderHistoryChange,
  side: 'before' | 'after',
  vehicleLabels: Readonly<Record<string, VehicleHistoryLabel>> = {},
): VehicleHistoryLabel => {
  const explicit = side === 'before' ? change.beforeDisplay : change.afterDisplay;
  const explicitSecondary = side === 'before'
    ? change.beforeSecondaryDisplay
    : change.afterSecondaryDisplay;
  if (explicit) return { primary: explicit, secondary: explicitSecondary ?? undefined };
  const value = side === 'before' ? change.before : change.after;
  if (value == null || value === '') return { primary: 'Не вказано' };
  if (typeof value !== 'string') return { primary: String(value) };
  const mapped = vehicleLabels[value];
  if (mapped) return mapped;
  // The API should provide board display data for a human-friendly label.
  // When an older response contains only an id, keep that exact value rather
  // than inventing misleading "current"/"previous" labels.
  return { primary: value };
};

const isReassignmentEntry = (
  entry: OrderHistoryEntry,
  vehicleChange: OrderHistoryChange | undefined,
) => {
  if (!vehicleChange) return false;
  if (entry.changes.some((change) =>
    change.field === 'assignmentStatus' && change.after === 'superseded')) {
    return true;
  }
  if (
    vehicleChange.before != null &&
    vehicleChange.before !== '' &&
    !isSameHistoryValue(vehicleChange.before, vehicleChange.after)
  ) {
    return true;
  }
  return /перепризнач|інший борт/i.test(entry.summary);
};

/**
 * Keeps only user-meaningful history changes. Raw audit entries remain
 * untouched; this projection is used exclusively by the timeline UI.
 */
export const getVisibleOrderHistoryChanges = (
  entry: OrderHistoryEntry,
): OrderHistoryChange[] => {
  const actualChanges = entry.changes.filter((change) =>
    change.field !== 'resolvedAttentionCodes' &&
    !isSameHistoryValue(change.before, change.after));
  const vehicleChange = actualChanges.find((change) => isVehicleHistoryField(change.field));

  if (!isReassignmentEntry(entry, vehicleChange)) {
    return actualChanges;
  }

  const hasConditionChanges = actualChanges.some((change) => conditionFields.has(change.field));
  return actualChanges.filter((change) =>
    isVehicleHistoryField(change.field) ||
    (hasConditionChanges && conditionFields.has(change.field))
  );
};

const actorRoleTitles = {
  admin: 'Змінено адміністратором',
  dispatcher: 'Змінено диспетчером',
  driver: 'Змінено водієм',
  logist: 'Змінено логістом',
  system: 'Змінено системою',
} as const;

export const getOrderHistoryEventTitle = (entry: OrderHistoryEntry) => {
  if (entry.type === 'created') return 'Замовлення створено';
  const vehicleChange = getVisibleOrderHistoryChanges(entry).find((change) =>
    isVehicleHistoryField(change.field));
  if (vehicleChange) {
    return vehicleChange.before == null || vehicleChange.before === ''
      ? 'Борт призначено'
      : 'Борт перепризначено';
  }
  if (
    entry.changes.length === 1 &&
    entry.changes[0]?.field === 'dispatcherComment' &&
    !entry.changes[0].before &&
    entry.changes[0].after
  ) {
    return 'Додано примітку';
  }
  if (entry.changes.some((change) => change.field === 'tripStage')) {
    return 'Статус рейсу змінено';
  }
  if (entry.type === 'trip_stage_changed') return 'Статус рейсу змінено';
  if (entry.type === 'status_changed') return 'Статус замовлення змінено';
  return actorRoleTitles[entry.actor.role];
};
