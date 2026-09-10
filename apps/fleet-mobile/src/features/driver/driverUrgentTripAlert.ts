import type { DriverTrip } from '@project-fleet/shared';

export type DriverUrgentTripAlertAppState =
  | 'active'
  | 'background'
  | 'inactive'
  | 'unknown';

export type DriverUrgentTripAlertState = {
  appState: DriverUrgentTripAlertAppState;
  closingTripId: string | null;
  trip: DriverTrip | null | undefined;
};

/**
 * Keep alert ownership independent from the urgent sheet: the sheet may be
 * minimized, while the driver still needs to respond to the same offer.
 */
export function shouldPlayDriverUrgentTripAlert({
  appState,
  closingTripId,
  trip,
}: DriverUrgentTripAlertState) {
  return Boolean(
    appState === 'active'
      && closingTripId !== trip?.id
      && trip?.priority === 'urgent'
      && trip.status === 'pending_driver',
  );
}
