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

/**
 * A cancelled closed trip is the mock/read-model signal that another role
 * removed the pending offer. Driver decisions and timeout recovery use the
 * `rejected` status, so they must not show this notice again.
 */
export const isRemoteUrgentAssignmentCancellation = (
  previousPendingUrgent: DriverTrip | null,
  currentTrip: DriverTrip | null,
  hasLocalClosing: boolean,
  now = Date.now(),
) => {
  if (!previousPendingUrgent || hasLocalClosing) {
    return false;
  }

  if (
    currentTrip?.id === previousPendingUrgent.id
    && currentTrip.status === 'cancelled'
  ) {
    return true;
  }

  // The HTTP driver list deliberately hides closed trips. If the pending trip
  // disappears before its deadline and the driver did not make a decision,
  // the offer was withdrawn by another role. The server-side cancellation
  // signal remains preferable, but this keeps the current REST projection
  // understandable until that signal is available.
  const deadline = previousPendingUrgent.confirmationExpiresAt;
  return currentTrip === null
    && typeof deadline === 'string'
    && Number.isFinite(Date.parse(deadline))
    && Date.parse(deadline) > now;
};
