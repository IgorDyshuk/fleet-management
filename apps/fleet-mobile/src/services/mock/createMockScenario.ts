import type { SessionStorage } from '@project-fleet/api-client';
import type { DriverShift, DriverTrip, FleetUser, Vehicle } from '@project-fleet/shared';

import {
  type AdminOverviewModel,
  type AdminOverviewService,
  type AdminRecentEvent,
} from '../../features/admin/adminOverviewModel.ts';
import {
  type AdminUserDetail,
  type AdminUserActiveShift,
  MockAdminUsersService,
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
import { MockOrdersService } from '../orders/mockOrdersService.ts';
import { mockOrderFixtures } from '../orders/mockOrderFixtures.ts';

const CURRENT_DRIVER_AUTH_ID = 'user-driver-1';
const CURRENT_DRIVER_ADMIN_ID = 'admin-worker-driver-1';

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
    ? resolveAuthUserId(vehicle.assignedDriver.id)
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

const resolveAuthUserId = (adminUserId: string) =>
  adminUserId === CURRENT_DRIVER_ADMIN_ID
    ? CURRENT_DRIVER_AUTH_ID
    : adminUserId;

const resolveAdminUserId = (authUserId: string) =>
  authUserId === CURRENT_DRIVER_AUTH_ID
    ? CURRENT_DRIVER_ADMIN_ID
    : authUserId;

const createScenarioFleetSnapshot = (): FleetSnapshot => {
  const demoVehicles: Vehicle[] = [
    { boardNumber: 'Борт 04', id: 'logist-demo-vehicle-04', model: 'VIP', operationalStatus: 'ready', plateNumber: 'AA 4404 КХ', supportsStandard: true, supportsXl: true },
    { boardNumber: 'Борт 05', id: 'logist-demo-vehicle-05', model: 'VIP', operationalStatus: 'ready', plateNumber: 'AA 5505 КХ', supportsStandard: true, supportsXl: true },
    { boardNumber: 'Борт 06', id: 'logist-demo-vehicle-06', model: 'VIP', operationalStatus: 'ready', plateNumber: 'AA 6606 КХ', supportsStandard: true, supportsXl: true },
    { boardNumber: 'Борт 07', id: 'logist-demo-vehicle-07', model: 'VIP', operationalStatus: 'repair', plateNumber: 'AA 7707 КХ', supportsStandard: true, supportsXl: true },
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
    (vehicle) => vehicle.assignedDriver?.id !== CURRENT_DRIVER_ADMIN_ID,
  );

  const users: FleetUser[] = [
    {
      fullName: 'Олег Петренко',
      id: CURRENT_DRIVER_AUTH_ID,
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
  ];

  const demoShifts: DriverShift[] = [
    { driverId: 'admin-worker-driver-3', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-02', startedAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'admin-vehicle-02' },
    { driverId: 'logist-demo-driver-04', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-04', startedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'logist-demo-vehicle-04' },
    { driverId: 'logist-demo-driver-05', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-05', startedAt: new Date(Date.now() - 4 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'logist-demo-vehicle-05' },
    { driverId: 'logist-demo-driver-06', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-logist-demo-06', startedAt: new Date(Date.now() - 5 * 60 * 60_000).toISOString(), status: 'active', vehicleId: 'logist-demo-vehicle-06' },
  ];
  const baseShifts: DriverShift[] = activeVehicleIds.map((vehicle, index) => ({
    driverId: vehicle.assignedDriver
      ? resolveAuthUserId(vehicle.assignedDriver.id)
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

  const trips: DriverTrip[] = [
    {
      completedAt: null,
      customerName: 'Ірина Бондаренко',
      customerPhone: '+380 67 555 24 10',
      destinationAddress: 'Київський крематорій, вул. Байкова, 16',
      dispatcherComment: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.',
      id: 'scenario-trip-urgent-276',
      operationName: 'Забір у морг',
      orderNumber: '№ 276',
      pickupAddress: 'вул. Велика Васильківська, 102',
      priority: 'urgent',
      rejectionComment: null,
      rejectionReason: null,
      scheduledAt: new Date(Date.now() + 25 * 60_000).toISOString(),
      size: 'standard',
      status: 'assigned',
      vehicleId: 'admin-vehicle-01',
    },
  ];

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
    const pendingUrgentTrips = snapshot.trips.filter(
      (trip) => trip.priority === 'urgent' && trip.status === 'pending_driver',
    );

    const attentionEvents = [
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
      ...pendingUrgentTrips.map((trip) => ({
        badge: 'Термінове',
        description: 'Очікує рішення водія',
        elapsed: 'Щойно',
        id: `attention-urgent-${trip.id}`,
        occurredAt: trip.scheduledAt,
        severity: 'warning' as const,
        targetId: trip.id,
        targetType: 'order' as const,
        title: `Замовлення ${trip.orderNumber}`,
      })),
    ];

    // Preview fixtures for the admin overview. They let the stakeholder review
    // every order-event card before the backend starts delivering these events.
    const recentEvents: AdminRecentEvent[] = [
      {
        accent: 'blue',
        description: 'Олег Петренко · Номер телефону оновлено',
        fallback: '✎',
        icon: { android: 'edit', ios: 'pencil', web: 'edit' },
        id: 'recent-user-updated',
        occurredAt: '2026-07-31T20:09:00.000Z',
        time: '20:09',
        targetId: 'admin-worker-driver-1',
        targetType: 'user',
        title: 'Дані користувача змінено',
      },
      {
        accent: 'green',
        description: 'AA 5566 OC · Статус: Справний',
        fallback: '🚘',
        icon: { android: 'directions_car', ios: 'car', web: 'directions_car' },
        id: 'recent-vehicle-ready',
        occurredAt: '2026-07-31T20:03:00.000Z',
        time: '20:03',
        targetId: 'admin-vehicle-01',
        targetType: 'vehicle',
        title: 'Борт повернуто в роботу',
      },
      {
        accent: 'green',
        description: 'PF-2026-01250 · Диспетчер Іван Петренко',
        fallback: '+',
        icon: { android: 'note_add', ios: 'doc.badge.plus', web: 'note_add' },
        id: 'recent-order-created',
        occurredAt: '2026-07-31T19:55:00.000Z',
        time: '19:55',
        targetId: 'mock-order-1248',
        targetType: 'order',
        title: 'Створено замовлення',
      },
      {
        accent: 'blue',
        description: 'Іван Петренко · PF-2026-01248 · Час подачі: 15:20 → 16:00',
        fallback: '✎',
        icon: { android: 'edit', ios: 'pencil', web: 'edit' },
        id: 'recent-order-updated',
        occurredAt: '2026-07-31T19:47:00.000Z',
        time: '19:47',
        targetId: 'mock-order-1248',
        targetType: 'order',
        title: 'Дані замовлення оновлено',
      },
      {
        accent: 'blue',
        description:
          'PF-2026-01247 · Логіст Марія Коваль · Очікує логіста → Виконавців призначено',
        fallback: '↻',
        icon: {
          android: 'sync_alt',
          ios: 'arrow.triangle.2.circlepath',
          web: 'sync_alt',
        },
        id: 'recent-order-status-changed',
        occurredAt: '2026-07-31T19:39:00.000Z',
        time: '19:39',
        targetId: 'mock-order-1247',
        targetType: 'order',
        title: 'Статус замовлення змінено',
      },
      {
        accent: 'blue',
        description:
          'PF-2026-01246 · Водій Олег Петренко · Виконавців призначено → Виконується',
        fallback: '↔',
        icon: {
          android: 'sync_alt',
          ios: 'arrow.triangle.2.circlepath',
          web: 'sync_alt',
        },
        id: 'recent-order-status-in-progress',
        occurredAt: '2026-07-31T19:32:00.000Z',
        time: '19:32',
        targetId: 'mock-order-1246',
        targetType: 'order',
        title: 'Статус замовлення змінено',
      },
      {
        accent: 'green',
        description: 'PF-2026-01245 · Водій Олег Петренко · Виконується → Завершено',
        fallback: '✓',
        icon: { android: 'check_circle', ios: 'checkmark.circle', web: 'check_circle' },
        id: 'recent-order-status-completed',
        occurredAt: '2026-07-31T19:28:00.000Z',
        time: '19:28',
        targetId: 'mock-order-1245',
        targetType: 'order',
        title: 'Статус замовлення змінено',
      },
      {
        accent: 'red',
        description:
          'PF-2026-01244 · Диспетчер Іван Петренко · Очікує логіста → Скасовано',
        fallback: '×',
        icon: { android: 'cancel', ios: 'xmark.circle', web: 'cancel' },
        id: 'recent-order-cancelled',
        occurredAt: '2026-07-31T19:24:00.000Z',
        time: '19:24',
        targetId: 'mock-order-1244',
        targetType: 'order',
        title: 'Статус замовлення змінено',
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
      recentEvents,
    };
  }
}

export interface MockScenarioServices {
  adminOverviewService: AdminOverviewService;
  adminUsersService: MockAdminUsersService;
  adminVehiclesService: MockAdminVehiclesService;
  authService: MockAuthService;
  driverService: MockDriverService;
  ordersService: MockOrdersService;
}

/**
 * Builds one in-memory demo world. Each screen keeps using its own service
 * interface, but mutations now travel to the other domains just as they will
 * after real HTTP integration.
 */
export const createMockScenario = (
  sessionStorage: SessionStorage,
): MockScenarioServices => {
  const authService = new MockAuthService(sessionStorage);
  let fleetService: MockFleetService | null = null;

  const adminUsersService = new MockAdminUsersService({
    hooks: {
      onUserChanged: (user, options) => {
        const scenarioUserId = resolveAuthUserId(user.id);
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
      onVehicleChanged: (vehicle) => {
        fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
        fleetService?.synchronizeDriverVehicleAssignment(
          vehicle.id,
          vehicle.assignedDriver
            ? {
                fullName: vehicle.assignedDriver.fullName,
                id: resolveAuthUserId(vehicle.assignedDriver.id),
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

  fleetService = new MockFleetService({
    hooks: {
      onBreakdown: (shift, input) => {
        const adminUserId = resolveAdminUserId(shift.driverId);
        const vehicle = adminVehiclesService.synchronizeDriverBreakdown(
          shift.vehicleId,
          { id: shift.id, startedAt: shift.startedAt },
          input,
          shift.endedAt ?? new Date().toISOString(),
        );
        adminUsersService.synchronizeDriverShift(adminUserId, null);
        fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
      },
      onShiftEnded: (shift) => {
        const adminUserId = resolveAdminUserId(shift.driverId);
        const vehicle = adminVehiclesService.synchronizeDriverShiftEnded(
          shift.vehicleId,
          { id: shift.id, startedAt: shift.startedAt },
          shift.endedAt ?? new Date().toISOString(),
        );
        adminUsersService.synchronizeDriverShift(adminUserId, null);
        fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
      },
      onShiftStarted: async (shift) => {
        const snapshot = await fleetService!.getSnapshot();
        const driver = snapshot.users.find((user) => user.id === shift.driverId);
        if (!driver) {
          return;
        }
        const adminUserId = resolveAdminUserId(shift.driverId);
        const adminShift: AdminUserActiveShift = {
          id: shift.id,
          number: toShiftNumber(shift.id),
          startedAt: shift.startedAt,
        };
        const vehicle = adminVehiclesService.synchronizeDriverShiftStarted(
          shift.vehicleId,
          { id: shift.id, startedAt: shift.startedAt },
          { fullName: driver.fullName, id: adminUserId },
        );
        adminUsersService.synchronizeDriverShift(adminUserId, adminShift);
        fleetService?.synchronizeVehicle(toFleetVehicle(vehicle));
      },
    },
    snapshot: createScenarioFleetSnapshot(),
  });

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
    ordersService: new MockOrdersService({ orders: mockOrderFixtures }),
  };
};
