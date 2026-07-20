import type { AdminUser, AuthUser } from '@project-fleet/shared';

interface MockUserRecord {
  user: AdminUser;
  password: string;
}

const INITIAL_TIMESTAMP = '2026-07-20T08:00:00.000Z';

const createInitialRecords = (): MockUserRecord[] => [
  {
    user: {
      id: 'mock-admin-1',
      fullName: 'Олена Марченко',
      role: 'admin',
      isActive: true,
      lastVehicleId: null,
      mustChangePassword: false,
      phone: '+380670000001',
      email: 'admin@project-fleet.test',
      lockedUntil: null,
      version: 1,
      createdAt: INITIAL_TIMESTAMP,
      updatedAt: INITIAL_TIMESTAMP,
    },
    password: 'AdminFleet2026!',
  },
  {
    user: {
      id: 'mock-driver-1',
      fullName: 'Андрій Коваль',
      role: 'driver',
      isActive: true,
      lastVehicleId: 'vehicle-12',
      mustChangePassword: false,
      phone: '+380670000002',
      email: null,
      lockedUntil: null,
      version: 1,
      createdAt: INITIAL_TIMESTAMP,
      updatedAt: INITIAL_TIMESTAMP,
    },
    password: 'DriverFleet2026!',
  },
];

const cloneUser = (user: AdminUser): AdminUser => ({ ...user });

export const toAuthUser = (user: AdminUser): AuthUser => ({
  id: user.id,
  fullName: user.fullName,
  role: user.role,
  isActive: user.isActive,
  lastVehicleId: user.lastVehicleId,
  mustChangePassword: user.mustChangePassword,
});

export class MockUsersStore {
  private records = createInitialRecords();

  private sequence = this.records.length;

  list(): AdminUser[] {
    return this.records.map(({ user }) => cloneUser(user));
  }

  get(userId: string): AdminUser | null {
    const record = this.records.find(({ user }) => user.id === userId);
    return record ? cloneUser(record.user) : null;
  }

  findByLogin(login: string): AdminUser | null {
    const normalizedLogin = login.trim().toLocaleLowerCase();
    const record = this.records.find(({ user }) =>
      [user.phone, user.email]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLocaleLowerCase() === normalizedLogin),
    );

    return record ? cloneUser(record.user) : null;
  }

  passwordMatches(userId: string, password: string): boolean {
    return this.records.some(
      (record) => record.user.id === userId && record.password === password,
    );
  }

  create(user: Omit<AdminUser, 'id'>, password: string): AdminUser {
    const createdUser: AdminUser = {
      ...user,
      id: `mock-user-${++this.sequence}`,
    };
    this.records = [...this.records, { user: createdUser, password }];
    return cloneUser(createdUser);
  }

  replace(user: AdminUser): AdminUser {
    const recordIndex = this.records.findIndex(
      (record) => record.user.id === user.id,
    );
    if (recordIndex < 0) {
      return cloneUser(user);
    }

    this.records = this.records.map((record, index) =>
      index === recordIndex ? { ...record, user: cloneUser(user) } : record,
    );
    return cloneUser(user);
  }

  setPassword(userId: string, password: string): void {
    this.records = this.records.map((record) =>
      record.user.id === userId ? { ...record, password } : record,
    );
  }

  countActiveAdmins(): number {
    return this.records.filter(
      ({ user }) => user.role === 'admin' && user.isActive,
    ).length;
  }
}
