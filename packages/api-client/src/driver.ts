import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  FleetUser,
  UrgentRejectionReason,
  Vehicle,
} from '@project-fleet/shared';

/** Transitional domain snapshot used by the current mobile UI and mock adapter. */
export interface DriverBootstrapState {
  users: FleetUser[];
  vehicles: Vehicle[];
  shifts: DriverShift[];
  trips: DriverTrip[];
}

/** Driver port deliberately derives the actor from the authenticated service. */
export interface DriverService {
  getBootstrapState(): Promise<DriverBootstrapState>;
  startShift(vehicleId: string): Promise<DriverShift>;
  endShift(shiftId: string): Promise<DriverShift>;
  /** Atomically ends the current shift and revokes the current server session. */
  endShiftAndLogout(shiftId: string): Promise<DriverShift>;
  acceptUrgentTrip(tripId: string): Promise<DriverTrip>;
  rejectUrgentTrip(
    tripId: string,
    reason: UrgentRejectionReason,
    comment?: string,
  ): Promise<DriverTrip>;
  /**
   * Driver declines a pending urgent trip because the assigned board is
   * actually unavailable. The service atomically records the breakdown,
   * ends the shift, and returns the linked order to logist attention.
   */
  reportUrgentTripVehicleProblem(
    tripId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift>;
  advanceTrip(tripId: string): Promise<DriverTrip>;
  reportBreakdown(
    shiftId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift>;
}
