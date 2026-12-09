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
  phone?: string | null;
}

/**
 * Auth identity returned by the onboarding-aware session domain.
 *
 * It is deliberately independent from FleetUser and WorkerDto: a current
 * session uses separate name fields, while fleet and worker lists keep the
 * display-oriented fullName field they already expose.
 */
export interface AuthUser {
  id: string;
  role: UserRole;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  profileCompleted: boolean;
  version: number;
}

/**
 * Transitional shape emitted by the already-existing HTTP adapter.
 *
 * This is not used by the mock onboarding domain and must not be used for new
 * application logic. It keeps the current adapter isolated until its real
 * backend contract is reviewed in the dedicated HTTP integration stage.
 */
export interface LegacyAuthUser {
  id: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  lastVehicleId: string | null;
}

/** Safe session identity available to current UI during the HTTP migration. */
export type AuthSessionUser = AuthUser | LegacyAuthUser;

export const getAuthUserDisplayName = (user: AuthSessionUser) => {
  if ('fullName' in user) {
    return user.fullName;
  }

  return [user.firstName, user.lastName].filter(Boolean).join(' ') || 'Користувач';
};

/**
 * Authentication state intentionally contains no access, refresh or challenge
 * tokens. Credential material stays inside AuthService and SessionStorage.
 */
export type AuthState =
  | { status: 'bootstrapping' }
  | { status: 'signed_out' }
  | {
      status: 'password_change_required';
      /**
       * The server intentionally does not issue an authenticated profile while
       * the temporary-password challenge is active. Mock mode may provide a
       * safe preview, HTTP mode uses null and shows the submitted login.
       */
      user: AuthSessionUser | null;
      login: string;
      expiresAt: string;
      passwordChangeFlow?: 'available' | 'pending';
    }
  | {
      status: 'authenticated';
      user: AuthSessionUser;
    };

/** Worker-management DTO used by administrative user lists and forms. */
export interface WorkerDto {
  id: string;
  fullName: string;
  role: UserRole;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** @deprecated Prefer WorkerDto in new worker-management code. */
export type AdminUser = WorkerDto;

export type VehicleOperationalStatus =
  | 'ready'
  | 'sanitation'
  | 'repair'
  | 'inactive';

export interface Vehicle {
  /**
   * A pre-assigned driver may take this board, but another driver must not
   * start a shift on it. This is not an active-shift status.
   */
  assignedDriverId?: string | null;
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

export type DriverTripServiceClass = 'standard' | 'vip';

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
  /** Legacy value kept only to read historical mock and HTTP projections. */
  | 'cannot_complete'
  | 'vehicle_problem'
  | 'cannot_arrive_on_time'
  | 'order_conditions_mismatch'
  | 'driver_unavailable'
  | 'other'
  | 'timeout';

export type BreakdownReason =
  | 'engine'
  | 'wheel'
  | 'accident'
  | 'electrical'
  | 'other';

export interface DriverTrip {
  /**
   * Stable link to the operational order. It is optional until the HTTP
   * driver projection exposes the field for every backend response.
   */
  orderId?: string | null;
  /** The vehicle assignment that created this driver-visible trip. */
  assignmentId?: string | null;
  /** Absolute urgent-decision deadline shared with the logist workspace. */
  confirmationExpiresAt?: string | null;
  id: string;
  orderNumber: string;
  vehicleId: string;
  priority: OrderPriority;
  status: DriverTripStatus;
  scheduledAt: string;
  pickupAddress: string;
  destinationAddress: string;
  operationName: string;
  serviceClass: DriverTripServiceClass;
  customerName: string;
  customerPhone: string;
  dispatcherComment: string;
  rejectionReason: UrgentRejectionReason | null;
  rejectionComment: string | null;
  /** Optional end of the same execution interval shown to management roles. */
  scheduledEndAt?: string | null;
  completedAt: string | null;
}

export const PROJECT_TIME_ZONE = 'Europe/Kyiv' as const;

export { orderOperationLabels, orderOperationOptions } from './orderOperations.ts';
export type { CurrentOrderOperationType, LegacyOrderOperationType, OrderOperationType } from './orderOperations.ts';
