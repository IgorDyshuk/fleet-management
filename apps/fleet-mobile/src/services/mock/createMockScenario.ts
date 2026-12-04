import { ApiError, isApiError, type SessionStorage } from '@project-fleet/api-client';
import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  FleetUser,
  UrgentRejectionReason,
  Vehicle,
} from '@project-fleet/shared';

import {
  type AdminAttentionEvent,
  type AdminOverviewModel,
  type AdminOverviewService,
  type AdminRecentEvent,
} from '../../features/admin/adminOverviewModel.ts';
import {
  type AdminUserDetail,
  type AdminUserActiveShift,
  MockAdminUsersService,
  type UserDeletionBlocker,
} from '../../features/admin/adminUsersModel.ts';
import {
  adminVehicleFixtures,
  type VehicleDto,
  MockAdminVehiclesService,
} from '../../features/admin/adminVehiclesModel.ts';
import { MockAuthService } from '../auth/mockAuthService.ts';
import { MockDriverService } from '../driver/mockDriverService.ts';
import { MockFleetService } from '../fleet/mockFleetService.ts';
import type { FleetSnapshot } from '../fleet/types.ts';
import type {
  OrderDetail,
  OrderHistoryActor,
  OrderListItem,
} from '../orders/ordersModel.ts';
import { MockOrdersService } from '../orders/mockOrdersService.ts';
import { mockOrderFixtures } from '../orders/mockOrderFixtures.ts';
import {
  CURRENT_MOCK_DRIVER_ADMIN_ID,
  CURRENT_MOCK_DRIVER_AUTH_ID,
  resolveMockAdminUserId,
  resolveMockAuthUserId,
} from './mockIdentity.ts';

export interface MockScenarioControls {
  confirmUrgentAssignment(orderId: string, driverName: string): Promise<OrderDetail>;
  rejectUrgentAssignment(
    orderId: string,
    reason: UrgentRejectionReason,
    comment: string | null,
    driverName: string,
    driverId?: string,
  ): Promise<OrderDetail>;
  rejectUrgentAssignmentForVehicleBreakdown(
    orderId: string,
    input: {
      breakdownComment: string | null;
      breakdownReason: BreakdownReason;
      driver: OrderHistoryActor;
    },
  ): Promise<OrderDetail>;
}

const toOperationalStatus = (status: VehicleDto['status']): Vehicle['operationalStatus'] => {
  if (status === 'maintenance') {
    return 'repair';
  }
  if (status === 'inactive') {
    return 'inactive';
  }
  return 'ready';
};

const toFleetVehicle = (vehicle: VehicleDto): Vehicle => ({
  assignedDriverId: vehicle.assignedDriver
    ? resolveMockAuthUserId(vehicle.assignedDriver.id)
    : null,
  boardNumber: vehicle.name,
  id: vehicle.id,
  model: vehicle.serviceClass === 'vip' ? 'VIP' : 'Стандартний',
  operationalStatus: toOperationalStatus(vehicle.status),
  plateNumber: vehicle.registrationNumber,
  supportsStandard: true,
  supportsXl: vehicle.serviceClass === 'vip',
});

const toFleetUser = (user: AdminUserDetail, id = user.id): FleetUser => ({
  fullName: user.fullName,
  id,
  isActive: user.accountStatus !== 'inactive',
  lastVehicleId: null,
  role: user.role,
});

const toDriverTrip = (order: OrderListItem): DriverTrip | null => {
  if (!order.assignedVehicle || !order.assignment || !['assigned', 'in_progress', 'completed'].includes(order.status)) {
    return null;
  }

  const status = order.status === 'completed'
    ? 'completed'
    : order.assignment.status === 'pending_driver'
      ? 'pending_driver'
      : order.tripStage === 'departed_to_pickup'
        ? 'departed_to_pickup'
        : order.tripStage === 'arrived_pickup'
          ? 'arrived_pickup'
          : order.tripStage === 'departed_to_destination'
            ? 'departed_to_destination'
            : 'assigned';
  return {
    assignmentId: order.assignment.id,
    completedAt: status === 'completed' ? order.updatedAt ?? null : null,
    confirmationExpiresAt: order.assignment.confirmationExpiresAt,
    customerName: order.customerName ?? 'Клієнт',
    customerPhone: '+380671234567',
    destinationAddress: order.destinationAddress,
    dispatcherComment: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.',
    // An urgent offer is an individual decision attempt. Keeping the order id
    // here made a re-assignment reuse the same trip identity while the prior
    // offer could still be closing, so the driver modal treated the new offer
    // as a hidden closing sheet.
    id: `scenario-trip-${order.id}-${order.assignment.id}`,
    operationName: order.operationType === 'mortuary_pickup'
      ? 'Забір у морг'
      : order.operationType === 'home_carry_out'
        ? 'Винос з дому'
        : order.operationType === 'cemetery_procession'
          ? 'Процесія на кладовище'
          : 'Транзит на кремацію',
    orderId: order.id,
    orderNumber: order.orderNumber,
    pickupAddress: order.pickupAddress,
    priority: order.priority,
    rejectionComment: null,
    rejectionReason: null,
    scheduledAt: order.scheduledAt,
    ...(order.scheduledEndAt ? { scheduledEndAt: order.scheduledEndAt } : {}),
    serviceClass: order.serviceClass,
    status,
    vehicleId: order.assignedVehicle.id,
  };
};

const createScenarioFleetSnapshot = (
  orders: readonly OrderListItem[] = mockOrderFixtures,
): FleetSnapshot => {
  const demoVehicles: Vehicle[] = [
    { boardNumber: 'Борт 04', id: 'logist-demo-vehicle-04', model: 'VIP', operationalStatus: 'ready', plateNumber: 'AA 4404 КХ', supportsStandard: true, supportsXl: true },
    { boardNumber: 'Борт 05', id: 'logist-demo-vehicle-05', model: 'VIP', operationalStatus: 'ready', plateNumber: 'AA 5505 КХ', supportsStandard: true, supportsXl: true },
    { boardNumber: 'Борт 06', id: 'logist-demo-vehicle-06', model: 'VIP', operationalStatus: 'ready', plateNumber: 'AA 6606 КХ', supportsStandard: true, supportsXl: true },
    { boardNumber: 'Борт 07', id: 'logist-demo-vehicle-07', model: 'VIP', operationalStatus: 'repair', plateNumber: 'AA 7707 КХ', supportsStandard: true, supportsXl: true },
    { boardNumber: 'Борт 08', id: 'logist-demo-vehicle-08', model: 'VIP', operationalStatus: 'ready', plateNumber: 'AA 8808 КХ', supportsStandard: true, supportsXl: true },
  ];
  const vehicles = [
    ...adminVehicleFixtures.map((vehicle) => {
      const fleetVehicle = toFleetVehicle(vehicle);
      if (vehicle.id === 'admin-vehicle-01' || vehicle.id === 'admin-vehicle-03') {
        return { ...fleetVehicle, supportsXl: true };
      }
      return fleetVehicle;
    }),
    ...demoVehicles,
  ];
  const activeVehicleIds = adminVehicleFixtures.filter(
    (vehicle) => vehicle.activeShift,
  );
  const vehiclesAssignedToOtherDrivers = adminVehicleFixtures.filter(
    (vehicle) => vehicle.assignedDriver?.id !== CURRENT_MOCK_DRIVER_ADMIN_ID,
  );

  const users: FleetUser[] = [
    {
      fullName: 'Олег Петренко',
      id: CURRENT_MOCK_DRIVER_AUTH_ID,
      isActive: true,
      lastVehicleId: 'admin-vehicle-01',
      role: 'driver',
    },
    ...vehiclesAssignedToOtherDrivers
      .map((vehicle, index) => ({
        fullName: vehicle.assignedDriver?.fullName ?? `Водій у зміні ${index + 1}`,
        id: vehicle.assignedDriver?.id ?? `scenario-driver-on-shift-${index + 1}`,
        isActive: true,
        lastVehicleId: vehicle.id,
        role: 'driver' as const,
      })),
    { fullName: 'Сергій Коваленко', id: 'logist-demo-driver-04', isActive: true, lastVehicleId: 'logist-demo-vehicle-04', role: 'driver' },
    { fullName: 'Дмитро Сидоренко', id: 'logist-demo-driver-05', isActive: true, lastVehicleId: 'logist-demo-vehicle-05', role: 'driver' },
    { fullName: 'Олег Ткаченко', id: 'logist-demo-driver-06', isActive: true, lastVehicleId: 'logist-demo-vehicle-06', role: 'driver' },
    { fullName: 'Максим Бойко', id: 'logist-demo-driver-08', isActive: true, lastVehicleId: 'logist-demo-vehicle-08', role: 'driver' },
  ];

  const demoShifts: DriverShift[] = [
    { driverId: 'admin-worker-driver-3', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-02', startedAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'admin-vehicle-02' },
    { driverId: 'logist-demo-driver-04', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-04', startedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'logist-demo-vehicle-04' },
    { driverId: 'logist-demo-driver-05', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-05', startedAt: new Date(Date.now() - 4 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'logist-demo-vehicle-05' },
    { driverId: 'logist-demo-driver-06', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-06', startedAt: new Date(Date.now() - 5 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'logist-demo-vehicle-06' },
    { driverId: 'logist-demo-driver-08', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-08', startedAt: new Date(Date.now() - 6 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'logist-demo-vehicle-08' },
  ];
  const baseShifts: DriverShift[] = activeVehicleIds.map((vehicle, index) => ({
    driverId: vehicle.assignedDriver
      ? resolveMockAuthUserId(vehicle.assignedDriver.id)
      : `scenario-driver-on-shift-${index + 1}`,
    endedAt: null,
    endedByUserId: null,
    endReason: null,
    id: vehicle.activeShift!.id,
    startedAt: vehicle.activeShift!.startedAt,
    status: 'active',
    vehicleId: vehicle.id,
  }));
  const shifts: DriverShift[] = [...baseShifts, ...demoShifts];

  const trips = orders
    .map(toDriverTrip)
    .filter((trip): trip is DriverTrip => trip !== null);

  return { shifts, trips, users, vehicles };
};

const toShiftNumber = (shiftId: string) => {
  const number = Number.parseInt(shiftId.replace(/\D/g, ''), 10);
  return Number.isFinite(number) && number > 0 ? number : 1;
};

class MockScenarioOverviewService implements AdminOverviewService {
  private readonly users: MockAdminUsersService;

  private readonly vehicles: MockAdminVehiclesService;

  private readonly fleet: MockFleetService;

  constructor(
    users: MockAdminUsersService,
    vehicles: MockAdminVehiclesService,
    fleet: MockFleetService,
  ) {
    this.users = users;
    this.vehicles = vehicles;
    this.fleet = fleet;
  }

  subscribe(listener: () => void) {
    return this.fleet.subscribe(listener);
  }

  async getOverview(): Promise<AdminOverviewModel> {
    const [users, vehicleResult, snapshot] = await Promise.all([
      this.users.listUsers(),
      this.vehicles.listVehicles(),
      this.fleet.getSnapshot(),
    ]);
    const vehicles = vehicleResult.items;
    const drivers = users.filter((user) => user.role === 'driver');
    const activeDrivers = drivers.filter((user) => user.status === 'on_shift');
    const activeVehicles = vehicles.filter((vehicle) => vehicle.isActive);
    const availableVehicles = vehicles.filter((vehicle) => vehicle.status === 'available');
    const maintenanceVehicles = vehicles.filter((vehicle) => vehicle.status === 'maintenance');
    const activeTrips = snapshot.trips.filter(
      (trip) => !['cancelled', 'completed', 'reassignment', 'rejected'].includes(trip.status),
    );
    // The admin demo deliberately keeps only the three approved review cards.
    // A board that enters repair during the scenario is appended dynamically.
    const attentionEvents: AdminAttentionEvent[] = [
      ...maintenanceVehicles.map((vehicle) => ({
        badge: 'Ремонт',
        description: 'Борт недоступний для нової зміни',
        elapsed: 'Щойно',
        id: `attention-maintenance-${vehicle.id}`,
        occurredAt: vehicle.updatedAt,
        severity: 'danger' as const,
        targetId: vehicle.id,
        targetType: 'vehicle' as const,
        title: `Борт ${vehicle.registrationNumber}`,
      })),
      {
        actorName: 'Олег Петренко',
        actorRole: 'Водій',
        badge: 'Ремонт',
        comment: 'Потрібна діагностика перед виїздом.',
        description: 'Електрообладнання · Потрібна діагностика',
        driver: { fullName: 'Олег Петренко', phone: '+38 (067) 123 45 67' },
        elapsed: '8 хв',
        id: 'attention-review-vehicle-repair',
        occurredAt: '2026-07-31T20:12:00.000Z',
        problem: 'Електрообладнання',
        severity: 'danger',
        targetId: 'admin-vehicle-01',
        targetType: 'vehicle',
        title: 'Борт AA 1020 ВК',
        updatedAt: '2026-07-31T20:15:00.000Z',
        vehicle: {
          name: 'Mercedes-Benz Sprinter',
          registrationNumber: 'AA 1020 ВК',
        },
      },
      {
        badge: 'Прострочено',
        description: 'Час подачі прострочено на 35 хв',
        elapsed: '35 хв',
        id: 'attention-review-pickup-overdue',
        occurredAt: '2026-07-31T20:05:00.000Z',
        severity: 'warning',
        targetId: 'mock-order-1246',
        targetType: 'order',
        title: 'Замовлення PF-2026-01246',
      },
      {
        badge: 'Борт недоступний',
        description: 'Призначений борт недоступний через несправність двигуна',
        elapsed: '24 хв',
        id: 'attention-review-resource-unavailable',
        occurredAt: '2026-07-31T19:46:00.000Z',
        severity: 'danger',
        targetId: 'mock-order-1247',
        targetType: 'order',
        title: 'Замовлення PF-2026-01247',
      },
    ];

    // Review fixtures for the approved logist event cards. HTTP will later
    // provide the same business events; mock mode keeps every card visible now.
    const recentEvents: AdminRecentEvent[] = [
      {
        accent: 'green',
        description:
          'Логіст Олена Кравченко · PF-2026-01248\nCadillac Escalade · AA 3344 МР',
        fallback: '+',
        icon: { android: 'add_circle', ios: 'car.circle', web: 'add_circle' },
        id: 'recent-logist-vehicle-assigned',
        occurredAt: '2026-07-31T20:09:00.000Z',
        time: '20:09',
        targetId: 'mock-order-1248',
        targetType: 'order',
        title: 'Призначив борт на замовлення',
      },
      {
        accent: 'blue',
        description:
          'Логіст Олена Кравченко · PF-2026-01247\nCadillac Escalade · AA 3344 МР → Renault Trafic · AA 5566 ОС',
        fallback: '↔',
        icon: {
          android: 'sync_alt',
          ios: 'arrow.triangle.2.circlepath',
          web: 'sync_alt',
        },
        id: 'recent-logist-vehicle-reassigned',
        occurredAt: '2026-07-31T20:03:00.000Z',
        time: '20:03',
        targetId: 'mock-order-1247',
        targetType: 'order',
        title: 'Перепризначив борт',
      },
      {
        accent: 'orange',
        description:
          'Логіст Олена Кравченко · PF-2026-01253\nВодій відхилив призначення · Попередній борт: Cadillac Escalade · AA 3344 МР',
        fallback: '↩',
        icon: { android: 'undo', ios: 'arrow.uturn.backward.circle', web: 'undo' },
        id: 'recent-logist-order-returned-to-queue',
        occurredAt: '2026-07-31T19:55:00.000Z',
        time: '19:55',
        targetId: 'mock-order-1253',
        targetType: 'order',
        title: 'Повернув замовлення в чергу',
      },
      {
        accent: 'green',
        description:
          'Логіст Олена Кравченко · Renault Trafic · AA 5566 ОС\nБорт знову доступний для призначення',
        fallback: '✓',
        icon: { android: 'build_circle', ios: 'wrench.and.screwdriver.fill', web: 'build_circle' },
        id: 'recent-logist-vehicle-repair-completed',
        occurredAt: '2026-07-31T19:47:00.000Z',
        time: '19:47',
        targetId: 'admin-vehicle-03',
        targetType: 'vehicle',
        title: 'Вивів борт з ремонту',
      },
      {
        accent: 'green',
        description:
          'Адміністратор Ірина Шевченко · Олег Петренко\nНомер телефону оновлено',
        fallback: '✎',
        icon: { android: 'edit', ios: 'pencil', web: 'edit' },
        id: 'recent-admin-user-updated',
        occurredAt: '2026-07-31T19:39:00.000Z',
        showInOverview: false,
        time: '19:39',
        targetId: 'admin-worker-driver-1',
        targetType: 'user',
        title: 'Оновив дані користувача',
      },
      {
        accent: 'blue',
        description:
          'Адміністратор Ірина Шевченко · Mercedes-Benz Sprinter · AA 1020 ВК\nБорт тимчасово недоступний для роботи',
        fallback: '⊘',
        icon: { android: 'block', ios: 'nosign', web: 'block' },
        id: 'recent-admin-vehicle-deactivated',
        occurredAt: '2026-07-31T19:35:00.000Z',
        showInOverview: false,
        time: '19:35',
        targetId: 'admin-vehicle-01',
        targetType: 'vehicle',
        title: 'Вивів борт з роботи',
      },
      {
        accent: 'green',
        description:
          'Диспетчер Іван Петренко · PF-2026-01250\nЗамовлення додано до черги логіста',
        fallback: '+',
        icon: { android: 'note_add', ios: 'doc.badge.plus', web: 'note_add' },
        id: 'recent-dispatcher-order-created',
        occurredAt: '2026-07-31T19:31:00.000Z',
        showInOverview: false,
        time: '19:31',
        targetId: 'mock-order-1250',
        targetType: 'order',
        title: 'Створив замовлення',
      },
      {
        accent: 'blue',
        description:
          'Диспетчер Іван Петренко · PF-2026-01248\nЧас подачі: 15:20 → 16:00',
        fallback: '✎',
        icon: { android: 'edit', ios: 'pencil', web: 'edit' },
        id: 'recent-dispatcher-order-updated',
        occurredAt: '2026-07-31T19:27:00.000Z',
        showInOverview: false,
        time: '19:27',
        targetId: 'mock-order-1248',
        targetType: 'order',
        title: 'Оновив дані замовлення',
      },
      {
        accent: 'red',
        description:
          'Диспетчер Іван Петренко · PF-2026-01244\nЗамовлення скасовано до призначення борта',
        fallback: '×',
        icon: { android: 'cancel', ios: 'xmark.circle', web: 'cancel' },
        id: 'recent-dispatcher-order-cancelled',
        occurredAt: '2026-07-31T19:22:00.000Z',
        showInOverview: false,
        time: '19:22',
        targetId: 'mock-order-1244',
        targetType: 'order',
        title: 'Скасував замовлення',
      },
      {
        accent: 'blue',
        description:
          'Водій Олег Петренко · PF-2026-01246\nОчікує виїзду → Прямує на подачу',
        fallback: '→',
        icon: { android: 'directions_car', ios: 'car.fill', web: 'directions_car' },
        id: 'recent-driver-trip-stage-updated',
        occurredAt: '2026-07-31T19:18:00.000Z',
        showInOverview: false,
        time: '19:18',
        targetId: 'mock-order-1246',
        targetType: 'order',
        title: 'Статус рейсу змінено',
      },
      {
        accent: 'green',
        description:
          'Водій Олег Петренко · PF-2026-01245\nРейс успішно завершено',
        fallback: '✓',
        icon: { android: 'check_circle', ios: 'checkmark.circle', web: 'check_circle' },
        id: 'recent-driver-trip-completed',
        occurredAt: '2026-07-31T19:14:00.000Z',
        showInOverview: false,
        time: '19:14',
        targetId: 'mock-order-1245',
        targetType: 'order',
        title: 'Завершив рейс',
      },
      {
        accent: 'red',
        description:
          'Водій Олег Петренко · Mercedes-Benz Sprinter · AA 1020 ВК\nЕлектрообладнання: потрібна діагностика',
        fallback: '!',
        icon: { android: 'build', ios: 'wrench.and.screwdriver.fill', web: 'build' },
        id: 'recent-driver-vehicle-breakdown',
        occurredAt: '2026-07-31T19:08:00.000Z',
        showInOverview: false,
        time: '19:08',
        targetId: 'admin-vehicle-01',
        targetType: 'vehicle',
        title: 'Повідомив про несправність борта',
      },
    ];

    return {
      attentionEvents,
      metrics: [
        {
          accent: 'green',
          current: activeDrivers.length,
          fallback: '👥',
          icon: { android: 'group', ios: 'person.2', web: 'group' },
          label: 'Водії у зміні',
          status: 'Активно',
          total: drivers.filter((driver) => driver.status !== 'inactive').length,
        },
        {
          accent: 'green',
          current: availableVehicles.length,
          fallback: '🚘',
          icon: { android: 'directions_car', ios: 'car', web: 'directions_car' },
          label: 'Вільні авто',
          status: 'Готові до рейсу',
          total: activeVehicles.length,
        },
        {
          accent: 'blue',
          current: activeTrips.length,
          fallback: '☑',
          icon: { android: 'assignment_turned_in', ios: 'checklist', web: 'assignment_turned_in' },
          label: 'Активні замовлення',
          status: 'В роботі',
        },
        {
          accent: 'red',
          current: attentionEvents.length,
          fallback: '!',
          icon: { android: 'warning', ios: 'exclamationmark.triangle', web: 'warning' },
          label: 'Проблемні ситуації',
          status: 'Потребують уваги',
        },
      ],
      recentEvents: [
        ...this.users.getDeletionAudit().reverse().map((audit): AdminRecentEvent => ({
          accent: 'red', description: `Адміністратор · ${audit.fullName}`,
          fallback: '×', icon: { ios: 'trash', android: 'delete', web: 'delete' },
          id: `user-deleted-${audit.id}`, occurredAt: audit.deletedAt,
          showInOverview: false, time: 'Щойно', title: 'Видалено працівника',
        })),
        ...recentEvents,
      ],
    };
  }
}

export interface MockScenarioServices {
  adminOverviewService: AdminOverviewService;
  adminUsersService: MockAdminUsersService;
  adminVehiclesService: MockAdminVehiclesService;
  authService: MockAuthService;
  driverService: MockDriverService;
  fleetService: MockFleetService;
  mockScenario: MockScenarioControls;
  ordersService: MockOrdersService;
}

export interface MockScenarioClock {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(timer: unknown): void;
}

/**
 * Builds one in-memory demo world. Each screen keeps using its own service
 * interface, but mutations now travel to the other domains just as they will
 * after real HTTP integration.
 */
export const createMockScenario = (
  sessionStorage: SessionStorage,
  options: {
    getActorUserId?: () => string | null;
    clock?: MockScenarioClock;
    orders?: readonly OrderListItem[];
  } = {},
): MockScenarioServices => {
  const now = options.clock?.now ?? Date.now;
  const initialOrders = options.orders ?? mockOrderFixtures;
  const schedule = options.clock?.setTimeout ?? ((callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    // Node test processes should not stay alive only because a five-minute
    // mock deadline is still scheduled. React Native ignores `unref`.
    (timer as unknown as { unref?: () => void }).unref?.();
    return timer;
  });
  const cancelScheduled = options.clock?.clearTimeout ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const authService = new MockAuthService(sessionStorage, now);
  let fleetService: MockFleetService | null = null;
  let ordersService: MockOrdersService | null = null;
  const urgentTimers = new Map<string, unknown>();

  const clearUrgentTimer = (orderId: string) => {
    const timer = urgentTimers.get(orderId);
    if (timer) cancelScheduled(timer);
    urgentTimers.delete(orderId);
  };

  const synchronizeOrderShift = async (shift: DriverShift | null, vehicleId: string) => {
    if (!ordersService || !fleetService) return;
    if (!shift) {
      await ordersService.synchronizeVehicleShift(vehicleId, null);
      return;
    }
    const snapshot = await fleetService.getSnapshot();
    const driver = snapshot.users.find((user) => user.id === shift.driverId);
    await ordersService.synchronizeVehicleShift(vehicleId, driver
      ? {
          driver: {
            id: resolveMockAdminUserId(driver.id),
            name: driver.fullName,
          },
          id: shift.id,
          startedAt: shift.startedAt,
        }
      : null);
  };

  const scheduleUrgentTimeout = (order: OrderDetail) => {
    clearUrgentTimer(order.id);
    const deadline = order.assignment?.confirmationExpiresAt;
    if (order.priority !== 'urgent' || order.status !== 'assigned' || order.assignment?.status !== 'pending_driver' || !deadline) {
      return;
    }
    const expire = async () => {
      if (!ordersService || !fleetService) return;
      const current = await ordersService.getOrder(order.id);
      if (current.status !== 'assigned' || current.assignment?.status !== 'pending_driver') return;
      const timedOut = await ordersService.timeoutPendingUrgentAssignment(order.id, {
        expectedVersion: current.version ?? 1,
        idempotencyKey: `scenario-timeout-${current.assignment.id}`,
      });
      fleetService.closeTripForOrder(timedOut.id, 'rejected');
    };
    const delay = Math.max(0, new Date(deadline).getTime() - now());
    urgentTimers.set(order.id, schedule(() => void expire(), delay));
  };

  const synchronizeOrderTrip = (order: OrderDetail) => {
    if (!fleetService) return;
    scheduleUrgentTimeout(order);
    const trip = toDriverTrip(order);
    if (trip) {
      fleetService.synchronizeTrip(trip);
      return;
    }
    fleetService.closeTripForOrder(
      order.id,
      order.assignment?.status === 'timed_out' ? 'rejected' : 'cancelled',
    );
  };

  const adminUsersService = new MockAdminUsersService({
    hooks: {
      deletion: {
        getActor: () => authService.getActor(
          options.getActorUserId ? options.getActorUserId() : authService.getAuthenticatedUserId(),
        ),
        isProtectedUser: (id) => authService.getActor(resolveMockAuthUserId(id))?.role === 'admin',
        getBlockers: (userId) => {
          const authId = resolveMockAuthUserId(userId);
          const snapshot = fleetService?.getCurrentSnapshot();
          const blockers: UserDeletionBlocker[] = [];
          const activeShifts = snapshot?.shifts.filter(
            (shift) => shift.driverId === authId && shift.status === 'active',
          ) ?? [];
          if (activeShifts.length) blockers.push('active_shift');
          if (
            adminVehiclesService.hasAssignedDriver(userId) ||
            snapshot?.vehicles.some((vehicle) => vehicle.assignedDriverId === authId)
          ) {
            blockers.push('assigned_vehicle');
          }
          const activeVehicleIds = new Set(activeShifts.map((shift) => shift.vehicleId));
          const hasTrips = snapshot?.trips.some((trip) =>
            activeVehicleIds.has(trip.vehicleId) &&
            !['completed', 'cancelled', 'rejected'].includes(trip.status));
          if (
            hasTrips || ordersService?.hasUnfinishedWorkForDriver(userId) ||
            ordersService?.hasUnfinishedWorkForDriver(authId)
          ) {
            blockers.push('unfinished_work');
          }
          return blockers;
        },
        onDelete: (userId) => {
          const authId = resolveMockAuthUserId(userId);
          authService.deleteManagedWorker(authId);
          fleetService?.removeUser(authId);
        },
      },
      onUserChanged: (user, options) => {
        const scenarioUserId = resolveMockAuthUserId(user.id);
        authService.synchronizeManagedWorker(
          {
            email: user.email,
            fullName: user.fullName,
            id: scenarioUserId,
            isActive: user.accountStatus !== 'inactive',
            mustChangePassword: user.mustChangePassword ?? false,
            phone: user.phone,
            role: user.role,
            version: user.version ?? 1,
          },
          options?.temporaryPassword,
        );
        fleetService?.synchronizeUser(toFleetUser(user, scenarioUserId));
      },
    },
  });

  const adminVehiclesService = new MockAdminVehiclesService({
    hooks: {
      assertDriverAvailable: (id) => authService.assertUserAccess(resolveMockAuthUserId(id)),
      assertCanArchive: (vehicleId) => {
        const snapshot = fleetService?.getCurrentSnapshot();
        if (snapshot?.trips.some((trip) => trip.vehicleId === vehicleId && !['completed', 'cancelled', 'rejected'].includes(trip.status)) || ordersService?.hasUnfinishedWorkForVehicle(vehicleId)) {
          throw new ApiError({ code: 'VEHICLE_HAS_ACTIVE_ASSIGNMENTS', kind: 'conflict', status: 409, message: 'Є незавершені рейси борта.' });
        }
        if (snapshot?.vehicles.some((vehicle) => vehicle.id === vehicleId && vehicle.operationalStatus === 'sanitation')) {
          throw new ApiError({ code: 'VEHICLE_HAS_OPEN_SANITATION', kind: 'conflict', status: 409, message: 'Спочатку завершіть санітарну обробку.' });
        }
      },
      onVehicleChanged: (vehicle) => {
        if (vehicle.archivedAt) { fleetService?.removeVehicle(vehicle.id); return; }
        fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
        fleetService?.synchronizeDriverVehicleAssignment(
          vehicle.id,
          vehicle.assignedDriver
            ? {
                fullName: vehicle.assignedDriver.fullName,
                id: resolveMockAuthUserId(vehicle.assignedDriver.id),
                isActive: true,
                lastVehicleId: vehicle.id,
                role: 'driver',
              }
            : null,
        );
      },
      onVehicleDeleted: (vehicleId) => fleetService?.removeVehicle(vehicleId),
    },
  });

  /**
   * Vehicle candidates also include logist-only demo boards. They are valid
   * Fleet resources but are not yet seeded in the compact admin fixtures, so
   * their breakdown must not abort the driver/order scenario.
   */
  const synchronizeBreakdownWithAdmin = (
    shift: DriverShift,
    input: { comment?: string; reason: BreakdownReason },
  ) => {
    try {
      const adminUserId = resolveMockAdminUserId(shift.driverId);
      const vehicle = adminVehiclesService.synchronizeDriverBreakdown(
        shift.vehicleId,
        { id: shift.id, startedAt: shift.startedAt },
        input,
        shift.endedAt ?? new Date().toISOString(),
      );
      adminUsersService.synchronizeDriverShift(adminUserId, null);
      fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
    } catch (error) {
      if (isApiError(error) && error.code === 'VEHICLE_NOT_FOUND') {
        return;
      }
      throw error;
    }
  };

  const initialFleetSnapshot = createScenarioFleetSnapshot(initialOrders);
  fleetService = new MockFleetService({
    hooks: {
      onBreakdown: (shift, input) => {
        synchronizeBreakdownWithAdmin(shift, input);
        return ordersService?.releaseFutureVehicleAssignments(
          shift.vehicleId,
          { breakdownReason: input.reason },
        );
      },
      onShiftEnded: async (shift) => {
        const adminUserId = resolveMockAdminUserId(shift.driverId);
        const vehicle = adminVehiclesService.synchronizeDriverShiftEnded(
          shift.vehicleId,
          { id: shift.id, startedAt: shift.startedAt },
          shift.endedAt ?? new Date().toISOString(),
        );
        adminUsersService.synchronizeDriverShift(adminUserId, null);
        fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
        await synchronizeOrderShift(null, shift.vehicleId);
      },
      onShiftStarted: async (shift) => {
        const snapshot = await fleetService!.getSnapshot();
        const driver = snapshot.users.find((user) => user.id === shift.driverId);
        if (!driver) {
          return;
        }
        const adminUserId = resolveMockAdminUserId(shift.driverId);
        const vehicle = adminVehiclesService.synchronizeDriverShiftStarted(
          shift.vehicleId,
          { id: shift.id, startedAt: shift.startedAt },
          { fullName: driver.fullName, id: adminUserId },
        );
        const adminShift: AdminUserActiveShift = {
          id: shift.id,
          number: toShiftNumber(shift.id),
          startedAt: shift.startedAt,
          vehicle: {
            id: vehicle.id,
            name: vehicle.name,
            registrationNumber: vehicle.registrationNumber,
          },
        };
        adminUsersService.synchronizeDriverShift(adminUserId, adminShift);
        fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
        await synchronizeOrderShift(shift, shift.vehicleId);
      },
      onTripAccepted: async (trip) => {
        if (!trip.orderId || !ordersService || !fleetService) return;
        const snapshot = await fleetService.getSnapshot();
        const driverId = snapshot.shifts.find(
          (shift) => shift.vehicleId === trip.vehicleId && shift.status === 'active',
        )?.driverId;
        const driver = snapshot.users.find((user) => user.id === driverId);
        await ordersService.confirmUrgentAssignment(trip.orderId, driver?.fullName ?? 'Водій');
      },
      onTripRejected: async (trip) => {
        if (!trip.orderId || !ordersService || !fleetService) return;
        const snapshot = await fleetService.getSnapshot();
        const driverId = snapshot.shifts.find((shift) => shift.vehicleId === trip.vehicleId && shift.status === 'active')?.driverId;
        const driver = snapshot.users.find((user) => user.id === driverId);
        await ordersService.rejectUrgentAssignment(
          trip.orderId,
          trip.rejectionReason ?? 'other',
          trip.rejectionComment,
          driver?.fullName ?? 'Водій',
          driver?.id,
        );
      },
      onUrgentTripVehicleProblem: async (trip, shift, input) => {
        const snapshot = await fleetService!.getSnapshot();
        const driver = snapshot.users.find((user) => user.id === shift.driverId);
        synchronizeBreakdownWithAdmin(shift, input);

        if (trip.orderId && ordersService) {
          await ordersService.rejectUrgentAssignmentForVehicleBreakdown(trip.orderId, {
            breakdownComment: input.comment ?? null,
            breakdownReason: input.reason,
            driver: {
              id: shift.driverId,
              name: driver?.fullName ?? 'Водій',
              role: 'driver',
            },
          });
        }
        await ordersService?.releaseFutureVehicleAssignments(
          shift.vehicleId,
          {
            breakdownReason: input.reason,
            summary: 'Борт став несправним — потрібне нове призначення',
          },
        );
      },
      onTripAdvanced: async (trip) => {
        if (trip.orderId && ordersService) {
          await ordersService.synchronizeTripProgress(trip.orderId, trip);
        }
      },
    },
    snapshot: initialFleetSnapshot,
  });

  const scenarioOrdersService = new MockOrdersService({
    onOrderChanged: synchronizeOrderTrip,
    now: () => new Date(now()).toISOString(),
    orders: initialOrders,
  });
  ordersService = scenarioOrdersService;

  const provisionActiveDriverAccounts = (snapshot: FleetSnapshot) => {
    const activeDriverIds = new Set(
      snapshot.shifts.filter((shift) => shift.status === 'active').map((shift) => shift.driverId),
    );
    for (const driver of snapshot.users.filter((user) => user.role === 'driver' && activeDriverIds.has(user.id))) {
      const login = driver.id === CURRENT_MOCK_DRIVER_AUTH_ID
        ? '+380501234567'
        : `+38067${String(Math.abs(Array.from(driver.id).reduce((sum, char) => sum + char.charCodeAt(0), 0))).padStart(7, '0').slice(-7)}`;
      authService.synchronizeManagedWorker({
        email: null,
        fullName: driver.fullName,
        id: driver.id,
        isActive: true,
        mustChangePassword: false,
        phone: login,
        role: 'driver',
        version: 1,
      }, driver.id === CURRENT_MOCK_DRIVER_AUTH_ID ? 'DriverDemo2026!' : 'DriverDemo2026!');
    }
  };

  provisionActiveDriverAccounts(initialFleetSnapshot);
  authService.setOnScenarioReset(async () => {
    for (const timer of urgentTimers.values()) cancelScheduled(timer);
    urgentTimers.clear();
    adminUsersService.reset();
    adminVehiclesService.reset();
    const resetFleetSnapshot = createScenarioFleetSnapshot(initialOrders);
    fleetService?.reset(resetFleetSnapshot);
    ordersService?.reset(initialOrders);
    provisionActiveDriverAccounts(resetFleetSnapshot);
  });

  const mockScenario: MockScenarioControls = {
    confirmUrgentAssignment: async (orderId, driverName) => {
      const snapshot = await fleetService!.getSnapshot();
      const trip = snapshot.trips.find((candidate) =>
        candidate.orderId === orderId && candidate.status === 'pending_driver');
      const shift = trip
        ? snapshot.shifts.find((candidate) =>
          candidate.vehicleId === trip.vehicleId && candidate.status === 'active')
        : null;
      if (trip && shift) {
        await fleetService!.acceptUrgentTrip(shift.driverId, trip.id);
      } else {
        await scenarioOrdersService.confirmUrgentAssignment(orderId, driverName);
      }
      return scenarioOrdersService.getOrder(orderId);
    },
    rejectUrgentAssignment: async (orderId, reason, comment, driverName, driverId) => {
      const snapshot = await fleetService!.getSnapshot();
      const trip = snapshot.trips.find((candidate) =>
        candidate.orderId === orderId && candidate.status === 'pending_driver');
      const shift = trip
        ? snapshot.shifts.find((candidate) =>
          candidate.vehicleId === trip.vehicleId && candidate.status === 'active')
        : null;
      if (trip && shift) {
        await fleetService!.rejectUrgentTrip(shift.driverId, trip.id, reason, comment ?? undefined);
      } else {
        await scenarioOrdersService.rejectUrgentAssignment(orderId, reason, comment, driverName, driverId);
      }
      return scenarioOrdersService.getOrder(orderId);
    },
    rejectUrgentAssignmentForVehicleBreakdown: async (orderId, input) => {
      const snapshot = await fleetService!.getSnapshot();
      const trip = snapshot.trips.find((candidate) =>
        candidate.orderId === orderId && candidate.status === 'pending_driver');
      const shift = trip
        ? snapshot.shifts.find((candidate) =>
          candidate.vehicleId === trip.vehicleId && candidate.status === 'active')
        : null;
      if (trip && shift) {
        await fleetService!.reportUrgentTripVehicleProblem(
          shift.driverId,
          trip.id,
          input.breakdownReason,
          input.breakdownComment ?? undefined,
        );
      } else {
        await scenarioOrdersService.rejectUrgentAssignmentForVehicleBreakdown(orderId, input);
      }
      return scenarioOrdersService.getOrder(orderId);
    },
  };

  return {
    adminOverviewService: new MockScenarioOverviewService(
      adminUsersService,
      adminVehiclesService,
      fleetService,
    ),
    adminUsersService,
    adminVehiclesService,
    authService,
    driverService: new MockDriverService(
      () => authService.getAuthenticatedUserId(),
      fleetService,
    ),
    fleetService,
    mockScenario,
    ordersService: scenarioOrdersService,
  };
};
