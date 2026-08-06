import {
  ApiError,
  isApiError,
  type DriverBootstrapState,
  type DriverService,
} from '@project-fleet/api-client';
import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  UrgentRejectionReason,
} from '@project-fleet/shared';

import type { FleetService } from '../fleet/types.ts';

interface LegacyErrorDescriptor {
  kind: 'forbidden' | 'not_found' | 'conflict' | 'validation';
  code: string;
  status: 400 | 403 | 404 | 409;
  retryable?: boolean;
}

const legacyErrorDescriptors = new Map<string, LegacyErrorDescriptor>([
  [
    'Користувача не знайдено або його обліковий запис заблоковано.',
    { kind: 'forbidden', code: 'USER_INACTIVE', status: 403 },
  ],
  [
    'Активну зміну водія не знайдено.',
    { kind: 'conflict', code: 'ACTIVE_SHIFT_NOT_FOUND', status: 409 },
  ],
  [
    'Ця дія доступна лише водієві.',
    { kind: 'forbidden', code: 'DRIVER_ROLE_REQUIRED', status: 403 },
  ],
  [
    'Рейс не належить активному борту водія.',
    { kind: 'forbidden', code: 'ORDER_NOT_ASSIGNED_TO_DRIVER', status: 403 },
  ],
  [
    'Операція з цим рейсом уже виконується. Зачекайте на результат.',
    {
      kind: 'conflict',
      code: 'ORDER_OPERATION_IN_PROGRESS',
      status: 409,
      retryable: true,
    },
  ],
  [
    'Розпочати зміну може лише водій.',
    { kind: 'forbidden', code: 'DRIVER_ROLE_REQUIRED', status: 403 },
  ],
  [
    'Обраний автомобіль не знайдено.',
    { kind: 'not_found', code: 'VEHICLE_NOT_FOUND', status: 404 },
  ],
  [
    'Цей автомобіль зараз не готовий до зміни.',
    { kind: 'conflict', code: 'VEHICLE_NOT_READY', status: 409 },
  ],
  [
    'У водія вже є активна зміна.',
    { kind: 'conflict', code: 'DRIVER_ACTIVE_SHIFT_EXISTS', status: 409 },
  ],
  [
    'Цей автомобіль уже зайнятий іншим водієм.',
    { kind: 'conflict', code: 'VEHICLE_ALREADY_OCCUPIED', status: 409 },
  ],
  [
    'Активну зміну не знайдено.',
    { kind: 'conflict', code: 'SHIFT_NOT_ACTIVE', status: 409 },
  ],
  [
    'Недостатньо прав для завершення цієї зміни.',
    { kind: 'forbidden', code: 'SHIFT_END_FORBIDDEN', status: 403 },
  ],
  [
    'Неможливо завершити зміну під час активного рейсу або очікування термінового рішення.',
    { kind: 'conflict', code: 'SHIFT_HAS_BLOCKING_ORDERS', status: 409 },
  ],
  [
    'Цей рейс не очікує рішення водія.',
    { kind: 'conflict', code: 'ORDER_DECISION_NOT_PENDING', status: 409 },
  ],
  [
    'Цей рейс уже не очікує рішення водія.',
    { kind: 'conflict', code: 'ORDER_DECISION_NOT_PENDING', status: 409 },
  ],
  [
    'Для іншої причини додайте короткий коментар.',
    { kind: 'validation', code: 'COMMENT_REQUIRED', status: 400 },
  ],
  [
    'Для поточного стану рейсу немає наступної дії.',
    { kind: 'conflict', code: 'ORDER_TRANSITION_NOT_ALLOWED', status: 409 },
  ],
  [
    'Спочатку завершіть поточний рейс цього борта.',
    { kind: 'conflict', code: 'ANOTHER_ORDER_IN_PROGRESS', status: 409 },
  ],
  [
    'Повідомити про поломку може лише водій активної зміни.',
    { kind: 'forbidden', code: 'BREAKDOWN_FORBIDDEN', status: 403 },
  ],
  [
    'Зміну вже завершено.',
    { kind: 'conflict', code: 'SHIFT_ALREADY_COMPLETED', status: 409 },
  ],
]);

const normalizeDriverError = (error: unknown): ApiError => {
  if (isApiError(error)) {
    return error;
  }

  const message =
    error instanceof Error ? error.message : 'Сталася невідома помилка.';
  const descriptor = legacyErrorDescriptors.get(message);
  if (!descriptor) {
    return new ApiError({
      kind: 'unknown',
      code: 'UNKNOWN_ERROR',
      message,
      cause: error,
    });
  }

  return new ApiError({
    ...descriptor,
    message,
    cause: error,
  });
};

export class MockDriverService implements DriverService {
  private readonly getActorUserId: () => string | null;

  private readonly fleetService: FleetService;

  constructor(
    getActorUserId: () => string | null,
    fleetService: FleetService,
  ) {
    this.getActorUserId = getActorUserId;
    this.fleetService = fleetService;
  }

  private requireActorUserId() {
    const actorUserId = this.getActorUserId();
    if (!actorUserId) {
      throw new ApiError({
        kind: 'unauthorized',
        code: 'AUTH_REQUIRED',
        message: 'Спочатку увійдіть у застосунок.',
        status: 401,
      });
    }

    return actorUserId;
  }

  getBootstrapState(): Promise<DriverBootstrapState> {
    return this.execute(() => {
      this.requireActorUserId();
      return this.fleetService.getSnapshot();
    });
  }

  /** Mock-only notification channel used by FleetProvider for shared scenarios. */
  subscribe(listener: () => void) {
    const subscribable = this.fleetService as FleetService & {
      subscribe?: (next: () => void) => () => void;
    };
    return subscribable.subscribe?.(listener) ?? (() => undefined);
  }

  startShift(vehicleId: string): Promise<DriverShift> {
    return this.execute(() =>
      this.fleetService.startShift(this.requireActorUserId(), vehicleId),
    );
  }

  endShift(shiftId: string): Promise<DriverShift> {
    return this.execute(() =>
      this.fleetService.endShift(this.requireActorUserId(), shiftId),
    );
  }

  endShiftAndLogout(shiftId: string): Promise<DriverShift> {
    return this.endShift(shiftId);
  }

  acceptUrgentTrip(tripId: string): Promise<DriverTrip> {
    return this.execute(() =>
      this.fleetService.acceptUrgentTrip(this.requireActorUserId(), tripId),
    );
  }

  rejectUrgentTrip(
    tripId: string,
    reason: UrgentRejectionReason,
    comment?: string,
  ): Promise<DriverTrip> {
    return this.execute(() =>
      this.fleetService.rejectUrgentTrip(
        this.requireActorUserId(),
        tripId,
        reason,
        comment,
      ),
    );
  }

  reportUrgentTripVehicleProblem(
    tripId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift> {
    return this.execute(() =>
      this.fleetService.reportUrgentTripVehicleProblem(
        this.requireActorUserId(),
        tripId,
        reason,
        comment,
      ),
    );
  }

  advanceTrip(tripId: string): Promise<DriverTrip> {
    return this.execute(() =>
      this.fleetService.advanceTrip(this.requireActorUserId(), tripId),
    );
  }

  reportBreakdown(
    shiftId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<DriverShift> {
    return this.execute(() =>
      this.fleetService.reportBreakdown(
        this.requireActorUserId(),
        shiftId,
        reason,
        comment,
      ),
    );
  }

  private async execute<TResult>(operation: () => Promise<TResult>) {
    try {
      return await operation();
    } catch (error) {
      throw normalizeDriverError(error);
    }
  }
}
