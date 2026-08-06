import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  FleetUser,
  UrgentRejectionReason,
  Vehicle,
} from '@project-fleet/shared';

export interface FleetSnapshot {
  users: FleetUser[];
  vehicles: Vehicle[];
  shifts: DriverShift[];
  trips: DriverTrip[];
}

export interface FleetService {
  getSnapshot(): Promise<FleetSnapshot>;
  startShift(driverId: string, vehicleId: string): Promise<DriverShift>;
  endShift(actorUserId: string, shiftId: string): Promise<DriverShift>;
  acceptUrgentTrip(actorUserId: string, tripId: string): Promise<DriverTrip>;
  rejectUrgentTrip(
    actorUserId: string,
    tripId: string,
    reason: UrgentRejectionReason,
    comment?: string,
  ): Promise<DriverTrip>;
  reportUrgentTripVehicleProblem(
    actorUserId: string,
    tripId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift>;
  advanceTrip(actorUserId: string, tripId: string): Promise<DriverTrip>;
  reportBreakdown(
    actorUserId: string,
    shiftId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift>;
}
