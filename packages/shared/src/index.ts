/**
 * Общие платформонезависимые типы и константы Project Fleet.
 * В этот пакет нельзя добавлять зависимости от React, React Native или браузерного DOM.
 */

export type UserRole = 'dispatcher' | 'logist' | 'driver' | 'admin';

export interface FleetUser {
  id: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  lastVehicleId: string | null;
}

/** Safe authenticated identity exposed to application UI. */
export interface AuthUser extends FleetUser {
  mustChangePassword: boolean;
}

/**
 * Authentication state intentionally contains no access, refresh or challenge
 * tokens. Credential material stays inside AuthService and SessionStorage.
 */
export type AuthState =
  | { status: 'bootstrapping' }
  | { status: 'signed_out' }
  | {
      status: 'password_change_required';
      user: AuthUser;
      expiresAt: string;
      passwordChangeFlow?: 'available' | 'pending';
    }
  | {
      status: 'authenticated';
      user: AuthUser;
    };

export interface AdminUser extends AuthUser {
  phone: string | null;
  email: string | null;
  lockedUntil: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type VehicleOperationalStatus =
  | 'ready'
  | 'sanitation'
  | 'repair'
  | 'inactive';

export interface Vehicle {
  id: string;
  boardNumber: string;
  model: string;
  plateNumber: string;
  operationalStatus: VehicleOperationalStatus;
  supportsStandard: boolean;
  supportsXl: boolean;
}

export type ShiftStatus = 'active' | 'completed';

export type ShiftEndReason = 'driver_finished' | 'logist_forced' | 'breakdown';

export interface DriverShift {
  id: string;
  driverId: string;
  vehicleId: string;
  status: ShiftStatus;
  startedAt: string;
  endedAt: string | null;
  endedByUserId: string | null;
  endReason: ShiftEndReason | null;
}

export type OrderPriority = 'urgent' | 'planned';

export type OrderSize = 'standard' | 'xl';

export type DriverTripStatus =
  | 'pending_driver'
  | 'assigned'
  | 'departed_to_pickup'
  | 'arrived_pickup'
  | 'departed_to_destination'
  | 'completed'
  | 'rejected'
  | 'reassignment'
  | 'cancelled';

export type UrgentRejectionReason =
  | 'cannot_complete'
  | 'vehicle_problem'
  | 'cannot_arrive_on_time'
  | 'other'
  | 'timeout';

export type BreakdownReason =
  | 'engine'
  | 'wheel'
  | 'accident'
  | 'electrical'
  | 'other';

export interface DriverTrip {
  id: string;
  orderNumber: string;
  vehicleId: string;
  priority: OrderPriority;
  status: DriverTripStatus;
  scheduledAt: string;
  pickupAddress: string;
  destinationAddress: string;
  operationName: string;
  size: OrderSize;
  customerName: string;
  customerPhone: string;
  dispatcherComment: string;
  rejectionReason: UrgentRejectionReason | null;
  rejectionComment: string | null;
  completedAt: string | null;
}

export const PROJECT_TIME_ZONE = 'Europe/Kyiv' as const;
