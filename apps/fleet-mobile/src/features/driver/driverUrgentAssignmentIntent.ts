type DriverUrgentAssignmentListener = (tripId: string) => void;

let listener: DriverUrgentAssignmentListener | null = null;
let pendingTripId: string | null = null;

const deliverPendingIntent = () => {
  if (!listener || !pendingTripId) return;
  const tripId = pendingTripId;
  pendingTripId = null;
  listener(tripId);
};

/**
 * Opens a newly assigned urgent trip in the already mounted driver workspace.
 * If a system push wakes the app before that workspace has mounted, the last
 * requested trip is retained until the screen subscribes.
 */
export const requestDriverUrgentAssignmentModal = (tripId: string) => {
  pendingTripId = tripId;
  deliverPendingIntent();
};

export const subscribeToDriverUrgentAssignmentModal = (
  nextListener: DriverUrgentAssignmentListener,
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

export const clearDriverUrgentAssignmentModalIntent = () => {
  pendingTripId = null;
};
