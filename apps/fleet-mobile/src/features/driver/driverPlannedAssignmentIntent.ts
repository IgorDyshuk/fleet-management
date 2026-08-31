type DriverPlannedAssignmentListener = (tripId: string) => void;

let listener: DriverPlannedAssignmentListener | null = null;
let pendingTripId: string | null = null;

const deliverPendingIntent = () => {
  if (!listener || !pendingTripId) return;
  const tripId = pendingTripId;
  pendingTripId = null;
  listener(tripId);
};

/**
 * Opens a newly assigned planned trip in the already mounted driver workspace.
 * If a system push wakes the app before that workspace has mounted, the last
 * requested trip is retained until the screen subscribes.
 */
export const requestDriverPlannedAssignmentModal = (tripId: string) => {
  pendingTripId = tripId;
  deliverPendingIntent();
};

export const subscribeToDriverPlannedAssignmentModal = (
  nextListener: DriverPlannedAssignmentListener,
) => {
  listener = nextListener;
  const pendingDelivery = setTimeout(deliverPendingIntent, 0);

  return () => {
    clearTimeout(pendingDelivery);
    if (listener === nextListener) {
      listener = null;
    }
  };
};

export const clearDriverPlannedAssignmentModalIntent = () => {
  pendingTripId = null;
};
