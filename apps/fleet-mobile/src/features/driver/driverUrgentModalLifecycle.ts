import type { DriverTrip } from '@project-fleet/shared';

export interface ClosingUrgentTrip {
  trip: DriverTrip;
  visible: boolean;
  animationComplete: boolean;
}

export const getUrgentTripForModal = (
  pendingUrgent: DriverTrip | null | undefined,
  closingUrgentTrip: ClosingUrgentTrip | null,
  previousPendingUrgent: DriverTrip | null,
) => {
  if (pendingUrgent) return pendingUrgent;
  if (closingUrgentTrip) {
    return closingUrgentTrip.animationComplete ? null : closingUrgentTrip.trip;
  }
  // On the first render after an HTTP refresh the pending trip is already
  // absent while closing state is being prepared. Retaining the previous trip
  // here prevents an unmount between those states.
  return previousPendingUrgent;
};

export const isUrgentModalVisible = (
  pendingUrgent: DriverTrip | null | undefined,
  closingUrgentTrip: ClosingUrgentTrip | null,
  previousPendingUrgent: DriverTrip | null,
) => pendingUrgent
  ? closingUrgentTrip?.trip.id === pendingUrgent.id
    ? closingUrgentTrip.visible
    : true
  : closingUrgentTrip?.visible ?? Boolean(previousPendingUrgent);
