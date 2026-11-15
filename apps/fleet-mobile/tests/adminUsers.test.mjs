import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  AdminUsersActionError,
  MockAdminUsersService,
  adminRoleFilters,
  adminPeopleFilters,
  adminUserStatusLabels,
  filterAdminUsers,
  getAdminUserInitials,
  isValidAdminUserEmail,
  isValidAdminUserPhone,
  normalizeAdminUserEmail,
  normalizeAdminUserFullName,
  normalizeAdminUserPhone,
  selectAdminWorkers,
  validateAdminUserDataInput,
} from '../src/features/admin/adminUsersModel.ts';
import { copyTemporaryPasswordToClipboard } from '../src/features/admin/adminClipboardModel.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

const users = [
  {
    avatarUrl: null,
    email: 'iryna@fleet.ua',
    fullName: 'Ірина Бондаренко',
    id: 'u-1',
    phone: '+380 67 555 24 10',
    role: 'dispatcher',
    status: 'online',
  },
  {
    avatarUrl: null,
    email: null,
    fullName: 'Олег Петренко',
    id: 'u-2',
    phone: '+380 50 123 45 67',
    role: 'driver',
    status: 'on_shift',
  },
  {
    avatarUrl: null,
    email: 'm.kovalenko@fleet.ua',
    fullName: 'Максим Коваленко',
    id: 'u-3',
    phone: null,
    role: 'logist',
    status: 'password_change_required',
  },
  {
    avatarUrl: null,
    email: 'admin@fleet.ua',
    fullName: 'Системний адміністратор',
    id: 'u-admin',
    phone: null,
    role: 'admin',
    status: 'online',
  },
];

test('admin users selector removes administrator before UI filtering', () => {
  const workers = selectAdminWorkers(users);

  assert.deepEqual(
    workers.map((user) => user.role),
    ['dispatcher', 'driver', 'logist'],
  );
  assert.equal(workers.some((user) => user.role === 'admin'), false);
});

test('admin role filters expose workers only and no administrator filter', () => {
  assert.deepEqual(
    adminRoleFilters.map((filter) => filter.value),
    ['all', 'driver', 'logist', 'dispatcher'],
  );
  assert.equal(
    adminRoleFilters.some((filter) => filter.label.includes('Адміністратор')),
    false,
  );
});

test('admin people filters combine roles with the deactivated users filter', () => {
  assert.deepEqual(
    adminPeopleFilters.map((filter) => filter.value),
    ['all', 'driver', 'logist', 'dispatcher', 'inactive'],
  );
  assert.deepEqual(
    filterAdminUsers({
      query: '',
      role: 'all',
      status: 'active',
      users,
    }).map((user) => user.id),
    ['u-1', 'u-2', 'u-3'],
  );
  const deactivatedUsers = [
    ...users,
    {
      ...users[0],
      id: 'u-4',
      fullName: 'Неактивний Користувач',
      status: 'inactive',
    },
  ];
  assert.deepEqual(
    filterAdminUsers({
      query: '',
      role: 'all',
      status: 'inactive',
      users: deactivatedUsers,
    }).map((user) => user.id),
    ['u-4'],
  );
});

test('activation lifecycle moves users between active, deactivated and all filters', async () => {
  const service = new MockAdminUsersService({ delayMs: 0, users });
  const deactivated = await service.deactivateUser('u-1');
  const afterDeactivation = await service.listUsers();

  assert.equal(deactivated.accountStatus, 'inactive');
  assert.deepEqual(
    filterAdminUsers({ query: '', role: 'all', status: 'active', users: afterDeactivation })
      .map((user) => user.id),
    ['u-2', 'u-3'],
  );
  assert.deepEqual(
    filterAdminUsers({ query: '', role: 'all', status: 'inactive', users: afterDeactivation })
      .map((user) => user.id),
    ['u-1'],
  );
  assert.equal(
    filterAdminUsers({ query: '', role: 'all', status: 'all', users: afterDeactivation }).length,
    3,
  );

  await service.activateUser('u-1');
  const afterActivation = await service.listUsers();
  assert.deepEqual(
    filterAdminUsers({ query: '', role: 'all', status: 'active', users: afterActivation })
      .map((user) => user.id),
    ['u-1', 'u-2', 'u-3'],
  );
  assert.equal(
    filterAdminUsers({ query: '', role: 'all', status: 'inactive', users: afterActivation }).length,
    0,
  );
});

test('admin users filtering supports all worker role filters', () => {
  assert.equal(
    filterAdminUsers({ query: '', role: 'all', status: 'all', users }).length,
    3,
  );
  assert.deepEqual(
    filterAdminUsers({ query: '', role: 'driver', status: 'all', users }).map(
      (user) => user.id,
    ),
    ['u-2'],
  );
  assert.deepEqual(
    filterAdminUsers({ query: '', role: 'logist', status: 'all', users }).map(
      (user) => user.id,
    ),
    ['u-3'],
  );
  assert.deepEqual(
    filterAdminUsers({
      query: '',
      role: 'dispatcher',
      status: 'all',
      users,
    }).map((user) => user.id),
    ['u-1'],
  );
});

test('admin users search matches name, phone and email without resetting role', () => {
  assert.deepEqual(
    filterAdminUsers({ query: ' іРиНа ', role: 'all', status: 'all', users }).map(
      (user) => user.id,
    ),
    ['u-1'],
  );
  assert.deepEqual(
    filterAdminUsers({ query: '0675552410', role: 'all', status: 'all', users }).map(
      (user) => user.id,
    ),
    ['u-1'],
  );
  assert.deepEqual(
    filterAdminUsers({
      query: 'KOVALENKO@FLEET',
      role: 'logist',
      status: 'all',
      users,
    }).map(
      (user) => user.id,
    ),
    ['u-3'],
  );
  assert.deepEqual(
    filterAdminUsers({ query: 'kovalenko', role: 'driver', status: 'all', users }),
    [],
  );
  assert.deepEqual(
    filterAdminUsers({
      query: 'адміністратор',
      role: 'all',
      status: 'all',
      users,
    }),
    [],
  );
  assert.deepEqual(
    filterAdminUsers({
      query: 'admin@fleet.ua',
      role: 'dispatcher',
      status: 'all',
      users,
    }),
    [],
  );
});

test('admin user statuses and fallback initials are typed and complete', () => {
  assert.deepEqual(Object.keys(adminUserStatusLabels).sort(), [
    'inactive',
    'offline',
    'on_shift',
    'online',
    'password_change_required',
  ]);
  assert.equal(getAdminUserInitials('Ірина Бондаренко'), 'ІБ');
  assert.equal(getAdminUserInitials(''), 'PF');
});

test('MockAdminUsersService returns a promise and defensive copies', async () => {
  const service = new MockAdminUsersService({ delayMs: 0, users });
  const first = await service.listUsers();
  first[0].fullName = 'Mutated';
  const second = await service.listUsers();

  assert.equal(second[0].fullName, 'Ірина Бондаренко');
});

test('MockAdminUsersService loads worker details but never exposes admin details', async () => {
  const service = new MockAdminUsersService({ delayMs: 0, users });
  const dispatcher = await service.getUserById('u-1');
  const hiddenAdmin = await service.getUserById('u-admin');
  const missing = await service.getUserById('missing-user');

  assert.equal(dispatcher?.id, 'u-1');
  assert.equal(dispatcher?.fullName, 'Ірина Бондаренко');
  assert.equal(dispatcher?.role, 'dispatcher');
  assert.equal(dispatcher?.accountStatus, 'active');
  assert.equal(dispatcher?.systemStatus, 'online');
  assert.equal(hiddenAdmin, null);
  assert.equal(missing, null);
});

test('MockAdminUsersService reset password returns a one-time temporary password and syncs list status', async () => {
  const service = new MockAdminUsersService({
    delayMs: 0,
    passwordFactory: {
      createInitialPassword: () => 'PF-INITIAL-0001',
      createResetPassword: (userId) => `PF-RESET-${userId}`,
    },
    users,
  });
  const shiftBeforeReset = (await service.getUserById('u-2'))?.activeShift;
  const result = await service.resetPassword('u-2');
  const detail = await service.getUserById('u-2');
  const list = await service.listUsers();

  assert.equal(result.temporaryPassword, 'PF-RESET-u-2');
  assert.equal(result.user.accountStatus, 'password_change_required');
  assert.deepEqual(result.user.activeShift, shiftBeforeReset);
  assert.equal(result.user.systemStatus, 'on_shift');
  assert.equal(detail?.accountStatus, 'password_change_required');
  assert.deepEqual(detail?.activeShift, shiftBeforeReset);
  assert.equal(detail?.systemStatus, 'on_shift');
  assert.equal(list.find((user) => user.id === 'u-2')?.status, 'password_change_required');
  assert.equal(
    detail?.activity.some((item) =>
      item.description.includes('Пароль було скинуто'),
    ),
    true,
  );
  assert.equal(Object.hasOwn(result.user, 'temporaryPassword'), false);
  assert.equal(Object.hasOwn(detail ?? {}, 'temporaryPassword'), false);
  assert.equal(Object.hasOwn(list.find((user) => user.id === 'u-2') ?? {}, 'temporaryPassword'), false);
});

test('temporary password clipboard helper copies the exact plaintext value once', async () => {
  const writes = [];
  const temporaryPassword = ' Fleet-Reset-2026!@#Aa ';
  const result = await copyTemporaryPasswordToClipboard(
    temporaryPassword,
    async (text) => {
      writes.push(text);
      return true;
    },
  );

  assert.equal(result, 'copied');
  assert.deepEqual(writes, [temporaryPassword]);
});

test('temporary password clipboard helper supports repeated explicit copies', async () => {
  const writes = [];
  const temporaryPassword = 'Fleet-Repeat-2026!';
  const writeText = async (text) => {
    writes.push(text);
    return true;
  };

  assert.equal(
    await copyTemporaryPasswordToClipboard(temporaryPassword, writeText),
    'copied',
  );
  assert.equal(
    await copyTemporaryPasswordToClipboard(temporaryPassword, writeText),
    'copied',
  );
  assert.deepEqual(writes, [temporaryPassword, temporaryPassword]);
});

test('temporary password clipboard helper reports safe failures without writing empty values', async () => {
  let writeCount = 0;
  const writeText = async () => {
    writeCount += 1;
    throw new Error('clipboard unavailable');
  };

  assert.equal(await copyTemporaryPasswordToClipboard('', writeText), 'missing');
  assert.equal(await copyTemporaryPasswordToClipboard(null, writeText), 'missing');
  assert.equal(
    await copyTemporaryPasswordToClipboard('Fleet-Failure-2026!', writeText),
    'failed',
  );
  assert.equal(writeCount, 1);
});

test('MockAdminUsersService updates only worker roles and never supports admin role details', async () => {
  const service = new MockAdminUsersService({ delayMs: 0, users });
  const updated = await service.updateUserRole('u-2', 'logist');
  const unchanged = await service.updateUserRole('u-2', 'logist');
  const list = await service.listUsers();

  assert.equal(updated.role, 'logist');
  assert.equal(unchanged.role, 'logist');
  assert.equal(list.find((user) => user.id === 'u-2')?.role, 'logist');
  assert.equal(await service.getUserById('u-admin'), null);
});

test('MockAdminUsersService activation lifecycle keeps users and active shifts safe', async () => {
  const service = new MockAdminUsersService({ delayMs: 0, users });

  await assert.rejects(
    () => service.deactivateUser('u-2'),
    (error) =>
      error instanceof AdminUsersActionError &&
      error.code === 'ACTIVE_SHIFT_CONFLICT',
  );

  const deactivated = await service.deactivateUser('u-1');
  assert.equal(deactivated.accountStatus, 'inactive');
  assert.equal(deactivated.systemStatus, 'offline');

  const activated = await service.activateUser('u-1');
  const list = await service.listUsers();

  assert.equal(activated.accountStatus, 'active');
  assert.equal(activated.systemStatus, 'offline');
  assert.equal(list.find((user) => user.id === 'u-1')?.status, 'offline');
});

test('admin edit validators normalize identity fields and reject invalid inputs', () => {
  assert.equal(normalizeAdminUserFullName('  Ірина   Бондаренко  '), 'Ірина Бондаренко');
  assert.equal(normalizeAdminUserPhone('+380 67 555 24 10'), '+380675552410');
  assert.equal(normalizeAdminUserPhone('067 555 24 10'), '+380675552410');
  assert.equal(normalizeAdminUserPhone(''), null);
  assert.equal(normalizeAdminUserEmail('  USER@Fleet.UA '), 'user@fleet.ua');
  assert.equal(normalizeAdminUserEmail('   '), null);
  assert.equal(isValidAdminUserPhone('+380675552410'), true);
  assert.equal(isValidAdminUserPhone('+123'), false);
  assert.equal(isValidAdminUserEmail('user@fleet.ua'), true);
  assert.equal(isValidAdminUserEmail('user@'), false);

  assert.deepEqual(
    validateAdminUserDataInput({
      email: null,
      fullName: '   ',
      phone: null,
    }).errors,
    {
      contactRequired: false,
      email: false,
      fullName: true,
      phone: true,
    },
  );
});

test('MockAdminUsersService updates editable data and keeps role statuses and shifts unchanged', async () => {
  const service = new MockAdminUsersService({
    delayMs: 0,
    users: [{ ...users[1], version: 3 }],
  });
  const before = await service.getUserById('u-2');
  const updated = await service.updateUserData('u-2', {
    email: '  OLEG.PETRENKO@FLEET.UA ',
    expectedVersion: 3,
    fullName: '  Олег   Петренко  ',
    phone: '050 999 88 77',
  });
  const list = await service.listUsers();

  assert.equal(updated.fullName, 'Олег Петренко');
  assert.equal(updated.phone, '+380509998877');
  assert.equal(updated.email, 'oleg.petrenko@fleet.ua');
  assert.equal(updated.role, before?.role);
  assert.equal(updated.status, before?.status);
  assert.equal(updated.accountStatus, before?.accountStatus);
  assert.equal(updated.systemStatus, before?.systemStatus);
  assert.deepEqual(updated.activeShift, before?.activeShift);
  assert.equal(updated.version, 4);
  assert.equal(list.find((user) => user.id === 'u-2')?.email, 'oleg.petrenko@fleet.ua');
  assert.equal(
    filterAdminUsers({ query: '9998877', role: 'driver', users: list }).at(0)?.id,
    'u-2',
  );
  assert.equal(
    updated.activity.some((item) => item.description === 'Дані користувача оновлено'),
    true,
  );
});

test('MockAdminUsersService rejects admin missing duplicates invalid contacts and version conflicts', async () => {
  const service = new MockAdminUsersService({
    delayMs: 0,
    users: [
      { ...users[0], version: 1 },
      { ...users[1], version: 1 },
      users[3],
    ],
  });

  await assert.rejects(
    () =>
      service.updateUserData('u-admin', {
        email: 'admin2@fleet.ua',
        fullName: 'Admin',
        phone: null,
      }),
    (error) =>
      error instanceof AdminUsersActionError && error.code === 'USER_NOT_FOUND',
  );
  await assert.rejects(
    () =>
      service.updateUserData('missing', {
        email: 'missing@fleet.ua',
        fullName: 'Missing User',
        phone: null,
      }),
    (error) =>
      error instanceof AdminUsersActionError && error.code === 'USER_NOT_FOUND',
  );
  await assert.rejects(
    () =>
      service.updateUserData('u-2', {
        email: null,
        fullName: 'Олег Петренко',
        phone: '+123',
      }),
    (error) =>
      error instanceof AdminUsersActionError && error.code === 'VALIDATION_ERROR',
  );
  await assert.rejects(
    () =>
      service.updateUserData('u-2', {
        email: null,
        fullName: 'Олег Петренко',
        phone: '+380 67 555 24 10',
      }),
    (error) =>
      error instanceof AdminUsersActionError &&
      error.code === 'USER_PHONE_ALREADY_EXISTS',
  );
  await assert.rejects(
    () =>
      service.updateUserData('u-2', {
        email: 'IRYNA@FLEET.UA',
        fullName: 'Олег Петренко',
        phone: '+380 50 123 45 67',
      }),
    (error) =>
      error instanceof AdminUsersActionError &&
      error.code === 'USER_EMAIL_ALREADY_EXISTS',
  );
  await assert.rejects(
    () =>
      service.updateUserData('u-2', {
        email: 'oleg@fleet.ua',
        expectedVersion: 999,
        fullName: 'Олег Петренко',
        phone: '+380 50 123 45 67',
      }),
    (error) =>
      error instanceof AdminUsersActionError && error.code === 'VERSION_CONFLICT',
  );
});

test('MockAdminUsersService creates workers with a one-time temporary password and shared list sync', async () => {
  const service = new MockAdminUsersService({
    delayMs: 0,
    passwordFactory: {
      createInitialPassword: () => 'PF-INITIAL-0001',
      createResetPassword: (userId) => `PF-RESET-${userId}`,
    },
    users,
  });
  const result = await service.createUser({
    email: '  NEW.DRIVER@FLEET.UA ',
    fullName: '  Новий   Водій  ',
    phone: '067 777 88 99',
    role: 'driver',
  });
  const detail = await service.getUserById(result.user.id);
  const list = await service.listUsers();
  const createdRow = list.find((user) => user.id === result.user.id);

  assert.equal(result.temporaryPassword, 'PF-INITIAL-0001');
  assert.equal(result.user.fullName, 'Новий Водій');
  assert.equal(result.user.phone, '+380677778899');
  assert.equal(result.user.email, 'new.driver@fleet.ua');
  assert.equal(result.user.role, 'driver');
  assert.equal(result.user.status, 'password_change_required');
  assert.equal(result.user.accountStatus, 'password_change_required');
  assert.equal(result.user.systemStatus, 'offline');
  assert.equal(result.user.activeShift, null);
  assert.equal(result.user.mustChangePassword, true);
  assert.equal(Object.hasOwn(result.user, 'temporaryPassword'), false);
  assert.equal(detail?.id, result.user.id);
  assert.equal(createdRow?.status, 'password_change_required');
  assert.equal(
    filterAdminUsers({ query: 'new.driver', role: 'driver', users: list }).at(0)?.id,
    result.user.id,
  );
  assert.equal(
    filterAdminUsers({ query: '677778899', role: 'all', users: list }).at(0)?.id,
    result.user.id,
  );
});

test('MockAdminUsersService createUser rejects admin role duplicates and invalid identity fields', async () => {
  const service = new MockAdminUsersService({ delayMs: 0, users });

  await assert.rejects(
    () =>
      service.createUser({
        email: 'admin2@fleet.ua',
        fullName: 'Admin User',
        phone: null,
        role: 'admin',
      }),
    (error) =>
      error instanceof AdminUsersActionError && error.code === 'FORBIDDEN_ROLE',
  );
  await assert.rejects(
    () =>
      service.createUser({
        email: null,
        fullName: '   ',
        phone: null,
        role: 'driver',
      }),
    (error) =>
      error instanceof AdminUsersActionError && error.code === 'VALIDATION_ERROR',
  );
  await assert.rejects(
    () =>
      service.createUser({
        email: null,
        fullName: 'Новий Водій',
        phone: '+380 67 555 24 10',
        role: 'driver',
      }),
    (error) =>
      error instanceof AdminUsersActionError &&
      error.code === 'USER_PHONE_ALREADY_EXISTS',
  );
  await assert.rejects(
    () =>
      service.createUser({
        email: 'IRYNA@FLEET.UA',
        fullName: 'Новий Диспетчер',
        phone: '+380 97 111 22 33',
        role: 'dispatcher',
      }),
    (error) =>
      error instanceof AdminUsersActionError &&
      error.code === 'USER_EMAIL_ALREADY_EXISTS',
  );

  const list = await service.listUsers();
  assert.equal(list.some((user) => user.role === 'admin' && user.id !== 'u-admin'), false);
});

test('admin users screen includes required states, refresh and callbacks', async () => {
  const [source, sharedList] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUsersScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUserList.tsx'),
  ]);

  assert.ok(source.includes('AdminUsersTopActions'));
  assert.ok(source.includes('Люди'));
  assert.equal(source.includes('Керування користувачами'), false);
  assert.ok(source.includes('Пошук за ім’ям, телефоном або email'));
  assert.ok(source.includes('<ScrollView'));
  assert.ok(source.includes('horizontal'));
  assert.ok(source.includes('contentContainerStyle={styles.filtersContent}'));
  assert.ok(source.includes('RefreshControl'));
  assert.ok(source.includes("status === 'loading'"));
  assert.ok(source.includes("status === 'refreshing'"));
  assert.ok(source.includes("status === 'error'"));
  assert.ok(source.includes('Нічого не знайдено'));
  assert.ok(source.includes('Очистити пошук'));
  assert.ok(source.includes('onAddUser'));
  assert.ok(source.includes('<FlatList'));
  assert.ok(source.includes('<AdminUserRow'));
  assert.ok(source.includes('onPress={() => onUserPress(item.user.id)}'));
  assert.ok(source.includes('accessibilityState={{ selected: isActive }}'));
  assert.ok(source.includes('accessibilityRole="tablist"'));
  assert.ok(sharedList.includes('getAdminUserInitials(fullName)'));
  assert.equal(source.includes('Адміністратори'), false);
});

test('admin people tab is connected to existing pager and tab bar', async () => {
  const [adminScreen, tabBar] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/components/navigation/MobileWorkspaceTabBar.tsx',
    ),
  ]);

  assert.ok(adminScreen.includes('import { AdminUsersScreen }'));
  assert.ok(adminScreen.includes('import { AdminCreateUserScreen }'));
  assert.ok(adminScreen.includes('import { AdminUserDetailScreen }'));
  assert.ok(adminScreen.includes('import { AdminEditUserScreen }'));
  assert.ok(adminScreen.includes('key="people"'));
  assert.ok(adminScreen.includes("ADMIN_TABS[index].key === 'people'"));
  assert.ok(adminScreen.includes('onAddUser={openAdminUserCreate}'));
  assert.ok(adminScreen.includes('onCreated={completeAdminUserCreate}'));
  assert.ok(adminScreen.includes('onUserPress={openAdminUser}'));
  assert.ok(adminScreen.includes('onEditUser={openAdminUserEdit}'));
  assert.ok(adminScreen.includes('onSaved={completeAdminUserEdit}'));
  assert.ok(adminScreen.includes('selectedUserId ?'));
  assert.ok(adminScreen.includes('userId={selectedUserId}'));
  assert.ok(adminScreen.includes('setSelectedUserId(userId)'));
  assert.ok(adminScreen.includes('setSelectedUserId(null)'));
  assert.ok(adminScreen.includes('setPeopleReloadKey((current) => current + 1)'));
  assert.ok(adminScreen.includes('setPeopleDetailReloadKey((current) => current + 1)'));
  assert.ok(adminScreen.includes('getAdminPeoplePageDepth({'));
  assert.ok(
    adminScreen.includes(
      "pointerEvents={peoplePageDepth === 0 ? 'auto' : 'none'}",
    ),
  );
  assert.ok(
    adminScreen.includes(
      "pointerEvents={peoplePageDepth === 1 ? 'auto' : 'none'}",
    ),
  );
  assert.ok(
    adminScreen.includes(
      "pointerEvents={peoplePageDepth === 2 ? 'auto' : 'none'}",
    ),
  );
  assert.ok(adminScreen.includes('Keyboard.dismiss()'));
  assert.ok(adminScreen.includes('const detailTransitionProgress = useSharedValue(0)'));
  assert.ok(adminScreen.includes('const tabProgress = useSharedValue(0)'));
  assert.ok(adminScreen.includes('const pagerRef = useAnimatedRef<Animated.ScrollView>()'));
  assert.ok(adminScreen.includes('pagerRef.current?.scrollTo({'));
  assert.ok(adminScreen.includes('animated: false'));
  assert.ok(adminScreen.includes('pagingEnabled'));
  assert.ok(adminScreen.includes('useAnimatedReaction('));
  assert.ok(adminScreen.includes('scrollTo(pagerRef, offset, 0, false)'));
  assert.ok(adminScreen.includes('isPagerTabTransitioning.value'));
  assert.ok(adminScreen.includes('scrollEnabled={!isPagerTabTransitioningInReact}'));
  assert.ok(adminScreen.includes('tabProgress.value = withTiming(nextIndex'));
  assert.ok(adminScreen.includes('duration: APP_PAGE_TRANSITION_DURATION_MS'));
  assert.ok(adminScreen.includes('easing: APP_PAGE_TRANSITION_EASING'));
  assert.ok(adminScreen.includes('getAdminPagerProgress('));
  assert.ok(adminScreen.includes('getAdminPagerIndexFromOffset('));
  assert.ok(adminScreen.includes('width: viewportWidth * ADMIN_TABS.length'));
  assert.ok(adminScreen.includes('const [isPeopleCreateOpen, setIsPeopleCreateOpen]'));
  assert.ok(adminScreen.includes('const [isPeopleDetailOpen, setIsPeopleDetailOpen]'));
  assert.ok(adminScreen.includes('const [isPeopleEditOpen, setIsPeopleEditOpen]'));
  assert.ok(adminScreen.includes('setIsPeopleDetailOpen(true)'));
  assert.ok(adminScreen.includes('setIsPeopleDetailOpen(false)'));
  assert.ok(adminScreen.includes("router.push('/(app)/admin/people/create')"));
  assert.ok(adminScreen.includes('setIsPeopleCreateOpen(false)'));
  assert.ok(adminScreen.includes('setIsPeopleEditOpen(true)'));
  assert.ok(adminScreen.includes('setIsPeopleEditOpen(false)'));
  assert.ok(adminScreen.includes('useAnimatedStyle'));
  assert.ok(
    adminScreen.includes(
      'translateX: -detailTransitionProgress.value * viewportWidth',
    ),
  );
  assert.ok(adminScreen.includes('{ width: viewportWidth * 3 }'));
  assert.ok(adminScreen.includes('isCreateOpen: isPeopleCreateOpen'));
  assert.ok(adminScreen.includes('isDetailOpen: isPeopleDetailOpen'));
  assert.ok(adminScreen.includes('isEditOpen: isPeopleEditOpen'));
  assert.ok(adminScreen.includes('APP_PAGE_TRANSITION_DURATION_MS'));
  assert.ok(adminScreen.includes('styles.peoplePages'));
  assert.ok(adminScreen.includes('query={peopleQuery}'));
  assert.ok(adminScreen.includes('selectedFilter={peopleFilter}'));
  assert.ok(adminScreen.includes("useState<AdminUsersPeopleFilter>('all')"));
  assert.equal(adminScreen.includes("setPeopleFilter('all')"), false);
  assert.equal(
    (adminScreen.match(/<MobileWorkspaceTabBar/g) ?? []).length,
    1,
  );
  assert.ok(tabBar.includes('accessibilityRole="tab"'));
  assert.ok(
    tabBar.includes('accessibilityState={{ selected: activeIndex === index }}'),
  );
});

test('admin people filter is not reset by the tab transition callbacks', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminScreen.tsx',
  );
  const tabIndexHandler = source.slice(
    source.indexOf('const setTabIndex = useCallback('),
    source.indexOf('const openAdminAccount = useCallback('),
  );
  const momentumHandler = source.slice(
    source.indexOf('const handleMomentumEnd = useCallback('),
    source.indexOf('if (!currentUser || currentUser.role !== \'admin\')'),
  );

  assert.equal(tabIndexHandler.includes('setPeopleFilter'), false);
  assert.equal(momentumHandler.includes('setPeopleFilter'), false);
});

test('people filters smoothly scroll within measured bounds and stay mounted during loading', async () => {
  const source = await readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUsersScreen.tsx');
  const filters = source.slice(source.indexOf('function AdminPeopleFilters('), source.indexOf('function AdminUsersStateCard('));
  assert.ok(filters.includes('getFilterScrollOffset(chipX, viewportWidth, contentWidth, offset)'));
  assert.ok(filters.includes('scrollTo({ animated: true, x: target, y: 0 })'));
  assert.ok(filters.includes('if (target !== null)'));
  assert.ok(filters.includes('onContentSizeChange='));
  assert.ok(filters.includes('contentOffset.x'));
  assert.ok(filters.includes('onPress={() => selectFilter(filter.value)}'));
  assert.equal(filters.includes('useEffect'), false);
  assert.equal(filters.includes('key={selectedFilter}'), false);
  // Loading, errors and empty results are rendered after the persistent strip.
  const header = source.slice(source.indexOf('ListHeaderComponent='), source.indexOf('maxToRenderPerBatch'));
  assert.ok(header.indexOf('<AdminPeopleFilters') < header.indexOf('{isLoading ?'));
});

test('admin users list passes stable userId instead of a route model', async () => {
  const [source, sharedList] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUsersScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUserList.tsx'),
  ]);

  assert.ok(source.includes('onUserPress(userId: string): void'));
  assert.ok(source.includes('onPress={() => onUserPress(item.user.id)}'));
  assert.ok(sharedList.includes('onPress={onPress}'));
  assert.ok(source.includes('query: string'));
  assert.ok(source.includes('selectedFilter: AdminUsersPeopleFilter'));
  assert.ok(source.includes('onFilterChange(filter: AdminUsersPeopleFilter): void'));
  assert.ok(source.includes('<AdminPeopleFilters'));
  assert.ok(source.includes('reloadKey: number'));
  assert.equal(source.includes('onUserPress(user: AdminUserListItem)'), false);
});

test('admin user detail hook loads details and exposes every mutation through the service', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/useAdminUserDetail.ts',
  );

  assert.ok(source.includes('service.getUserById(userId)'));
  assert.ok(source.includes("status: user ? 'success' : 'not_found'"));
  assert.ok(source.includes("loadUser('refreshing')"));
  assert.ok(source.includes('actionInFlightRef.current'));
  assert.ok(source.includes('service.resetPassword(userId)'));
  assert.ok(source.includes('reloadKey'));
  assert.ok(source.includes('service.updateUserRole(userId, role, state.user?.version)'));
  assert.ok(source.includes('service.deactivateUser(userId, state.user?.version)'));
  assert.ok(source.includes('service.activateUser(userId, state.user?.version)'));
  assert.ok(source.includes("loadUser('refreshing')"));
  assert.ok(source.includes("error.code === 'VERSION_CONFLICT'"));
  assert.ok(source.includes('ACTIVE_SHIFT_CONFLICT'));
});

test('admin user detail screen contains profile statuses actions activity and accessibility labels', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminUserDetailScreen.tsx',
  );

  assert.ok(source.includes('Повернутися до списку людей'));
  assert.ok(source.includes('Додаткові дії'));
  assert.ok(source.includes('onEditUser(userId)'));
  assert.equal(source.includes('Редагування підключимо разом із формою користувача'), false);
  assert.ok(source.includes('Статус акаунту'));
  assert.ok(source.includes('Статус у системі'));
  assert.ok(source.includes('Борт на зміні'));
  assert.ok(source.includes('formatShiftVehicleValue'));
  assert.ok(source.includes("user.role === 'driver' ? ("));
  assert.ok(source.includes('Зміна №${shift.number} (з ${startedAt})'));
  assert.ok(source.includes('formatShiftValue'));
  assert.ok(source.includes('formatSystemStatusValue(user.systemStatus, user.activeShift)'));
  assert.ok(source.includes('Дії'));
  assert.ok(source.includes('Скинути пароль'));
  assert.ok(source.includes('Змінити роль'));
  assert.ok(source.includes('Деактивувати користувача'));
  assert.ok(source.includes('Активувати користувача'));
  assert.ok(source.includes('title={getUserHistoryTitle(user.role)}'));
  assert.equal(source.includes('count={user.activity.length}'), false);
  assert.ok(source.includes('formatActivityCount'));
  assert.equal(source.includes('Останні дії зміни'), false);
  assert.equal(source.includes('Інші дії'), false);
  assert.ok(source.includes('<UserActivityCard'));
  assert.ok(source.includes('RefreshControl'));
  assert.ok(source.includes('Не вдалося завантажити дані користувача'));
  assert.ok(source.includes('Користувача не знайдено'));
  assert.ok(source.includes('Спробувати ще раз'));
  assert.ok(source.includes('Повернутися до списку'));
  assert.ok(source.includes('accessibilityLabel="Скинути пароль"'));
  assert.ok(source.includes('accessibilityLabel="Змінити роль"'));
  assert.ok(source.includes('styles.profileSummaryRow'));
  assert.ok(source.includes('styles.profileSummaryCopy'));
  assert.ok(source.includes("getAdminUserInitials(fullName)"));
  assert.ok(source.includes('onError={() => setHasImageError(true)}'));
});

test('admin user detail screen implements reset password one-time result and role change without admin', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminUserDetailScreen.tsx',
  );

  assert.ok(source.includes('Скинути пароль користувача?'));
  assert.ok(source.includes('Тимчасовий пароль створено'));
  assert.ok(source.includes('Пароль буде показано лише один раз'));
  assert.ok(source.includes('temporaryPassword'));
  assert.ok(source.includes('temporaryPasswordAfterConfirmClose'));
  assert.ok(source.includes('onClosed={finishResetConfirmClose}'));
  assert.ok(source.includes('setTemporaryPassword(null)'));
  assert.ok(source.includes('copyTemporaryPasswordWithSystemClipboard'));
  assert.ok(source.includes('Пароль скопійовано'));
  assert.ok(source.includes('Не вдалося скопіювати пароль'));
  assert.ok(source.includes('AccessibilityInfo.announceForAccessibility'));
  assert.ok(source.includes("value: 'driver'"));
  assert.ok(source.includes("value: 'logist'"));
  assert.ok(source.includes("value: 'dispatcher'"));
  assert.equal(source.includes("value: 'admin'"), false);
  assert.ok(source.includes('if (user?.role === role)'));
  assert.ok(source.includes('setRoleAfterSheetClose(role)'));
  assert.ok(source.includes('onClosed={finishRoleSheetClose}'));
  assert.ok(source.includes('<AdminOptionSheet'));
  assert.ok(source.includes('options={roleOptions}'));
  assert.ok(source.includes('Змінити роль користувача?'));
});

test('admin user detail screen confirms activation changes and keeps conflicts visible', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminUserDetailScreen.tsx',
  );

  assert.ok(source.includes('Деактивувати користувача?'));
  assert.ok(source.includes('Активувати користувача?'));
  assert.ok(source.includes('Користувач не зможе увійти або продовжити роботу в системі.'));
  assert.ok(source.includes('await activateUser()'));
  assert.ok(source.includes('await deactivateUser()'));
  assert.ok(source.includes('actionError'));
  assert.ok(source.includes('accessibilityRole="alert"'));
});

test('admin user detail hides sessions while the service keeps session management available', async () => {
  const [detailHook, sessionsHook, detailScreen, httpService] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminUserDetail.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminUserSessions.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUserDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/services/admin/httpAdminUsersService.ts'),
  ]);

  assert.ok(detailHook.includes("error.code === 'VERSION_CONFLICT'"));
  assert.ok(detailHook.includes("await loadUser('refreshing', true)"));
  assert.ok(detailHook.includes('reportError(normalizeApiError(error))'));
  assert.ok(sessionsHook.includes('service.revokeUserSession(userId, sessionId)'));
  assert.ok(sessionsHook.includes('service.revokeAllUserSessions(userId)'));
  assert.ok(sessionsHook.includes("await load('refreshing')"));
  assert.equal(detailScreen.includes('useAdminUserSessions'), false);
  assert.equal(detailScreen.includes('AdminUserSessionsCard'), false);
  assert.equal(detailScreen.includes('Сесії'), false);
  assert.equal(detailScreen.includes('Відкликати всі сесії'), false);
  assert.ok(httpService.includes('idempotencyKey: createIdempotencyKey()'));
  assert.equal(httpService.includes('console.log'), false);
});

test('admin edit user screen exposes safe editable fields validation and save flow', async () => {
  const [screen, hook, button] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminEditUserScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminEditUser.ts'),
    readRepositoryFile('apps/fleet-mobile/src/components/ActionButton.tsx'),
  ]);

  assert.ok(screen.includes('Редагувати дані'));
  assert.ok(screen.includes('accessibilityLabel="Повернутися до користувача"'));
  assert.ok(screen.includes('accessibilityLabel="Зберегти зміни користувача"'));
  assert.ok(screen.includes('Ім’я та прізвище'));
  assert.ok(screen.includes('Номер телефону'));
  assert.ok(screen.includes('Email'));
  assert.ok(screen.includes('UkrainianPhoneInput'));
  assert.ok(screen.includes('keyboardType="email-address"'));
  assert.ok(screen.includes('autoCapitalize="none"'));
  assert.ok(screen.includes('autoCorrect={false}'));
  assert.ok(screen.includes('KeyboardAvoidingView'));
  assert.ok(screen.includes('keyboardShouldPersistTaps="handled"'));
  assert.ok(screen.includes('Вийти без збереження?'));
  assert.ok(screen.includes('Внесені зміни буде втрачено.'));
  assert.ok(screen.includes('Продовжити редагування'));
  assert.ok(screen.includes('Зберегти зміни'));
  assert.ok(screen.includes('Збереження…'));
  assert.ok(screen.includes('disabled={!canSubmit}'));
  assert.ok(screen.includes('onSaved(updatedUser)'));
  assert.ok(screen.includes('Користувача не знайдено'));
  assert.equal(screen.includes('Змінити роль'), false);
  assert.equal(screen.includes('Скинути пароль'), false);
  assert.equal(screen.includes('Деактивувати користувача'), false);
  assert.equal(screen.includes('Статус акаунту'), false);
  assert.ok(hook.includes('service.getUserById(userId)'));
  assert.ok(hook.includes('service.updateUserData(userId'));
  assert.ok(hook.includes('isSavingRef'));
  assert.ok(hook.includes('expectedVersion: user.version'));
  assert.ok(hook.includes('Вкажіть ім’я та прізвище'));
  assert.ok(hook.includes('Вкажіть коректний номер телефону'));
  assert.ok(hook.includes('Вкажіть коректний email'));
  assert.ok(hook.includes('Номер телефону є обов’язковим для входу'));
  assert.ok(hook.includes('Користувач із таким номером уже існує'));
  assert.ok(hook.includes('Користувач із таким email уже існує'));
  assert.ok(hook.includes('Дані користувача вже змінено. Оновіть сторінку'));
  assert.ok(hook.includes('Не вдалося зберегти зміни'));
  assert.ok(button.includes('accessibilityLabel={resolvedAccessibilityLabel}'));
});

test('admin create user screen exposes role-safe form and one-time password modal', async () => {
  const [screen, hook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminCreateUserScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminCreateUser.ts'),
  ]);

  assert.ok(screen.includes('Додати користувача'));
  assert.ok(screen.includes('accessibilityLabel="Повернутися до списку людей"'));
  assert.ok(screen.includes('accessibilityLabel="Створити користувача"'));
  assert.ok(screen.includes('Ім’я та прізвище'));
  assert.ok(screen.includes('autoCapitalize="words"'));
  assert.ok(screen.includes('Роль'));
  assert.ok(screen.includes('accessibilityRole="radio"'));
  assert.ok(screen.includes('accessibilityState={{ selected: isSelected }}'));
  assert.ok(screen.includes('Номер телефону'));
  assert.ok(screen.includes('UkrainianPhoneInput'));
  assert.ok(screen.includes('Email'));
  assert.ok(screen.includes('keyboardType="email-address"'));
  assert.ok(screen.includes('autoCapitalize="none"'));
  assert.ok(screen.includes('autoCorrect={false}'));
  assert.ok(hook.includes('Вкажіть номер телефону для входу'));
  assert.ok(screen.includes('Після створення буде згенеровано тимчасовий пароль'));
  assert.ok(screen.includes('Створення…'));
  assert.ok(screen.includes('disabled={isCreating}'));
  assert.ok(screen.includes('submitAttempted ? { ...fieldErrors } : {}'));
  assert.ok(hook.includes('const [submitAttempted, setSubmitAttempted] = useState(false)'));
  assert.ok(hook.includes('setSubmitAttempted(true)'));
  assert.ok(hook.includes('if (hasFieldErrors(fieldErrors) || !form.role)'));
  assert.ok(screen.includes('Користувача створено'));
  assert.ok(screen.includes('Тимчасовий пароль'));
  assert.ok(screen.includes('Пароль буде показано лише один раз'));
  assert.ok(screen.includes('accessibilityLabel="Скопіювати тимчасовий пароль"'));
  assert.ok(screen.includes('copyTemporaryPasswordWithSystemClipboard'));
  assert.ok(screen.includes('Пароль скопійовано'));
  assert.ok(screen.includes('Не вдалося скопіювати пароль'));
  assert.ok(screen.includes('AccessibilityInfo.announceForAccessibility'));
  assert.ok(screen.includes('Готово'));
  assert.ok(screen.includes('clearSuccess()'));
  assert.ok(screen.includes('onCreated(createdUser)'));
  assert.ok(screen.includes('Вийти без збереження?'));
  assert.ok(screen.includes('Введені дані буде втрачено.'));
  assert.ok(screen.includes('Продовжити заповнення'));
  assert.ok(screen.includes('KeyboardAvoidingView'));
  assert.ok(screen.includes('keyboardShouldPersistTaps="handled"'));
  assert.ok(screen.includes('SMS або email із паролем не надсилаються автоматично.'));
  assert.equal(screen.includes("value: 'admin'"), false);
  assert.ok(hook.includes('service.createUser'));
  assert.ok(hook.includes('isCreatingRef'));
  assert.ok(hook.includes("value: 'driver'"));
  assert.ok(hook.includes("value: 'logist'"));
  assert.ok(hook.includes("value: 'dispatcher'"));
  assert.equal(hook.includes("value: 'admin'"), false);
  assert.ok(hook.includes('Оберіть роль користувача'));
  assert.ok(hook.includes('Вкажіть ім’я та прізвище'));
  assert.ok(hook.includes('Вкажіть коректний номер телефону'));
  assert.ok(hook.includes('Вкажіть коректний email'));
  assert.ok(hook.includes('Користувач із таким номером уже існує'));
  assert.ok(hook.includes('Користувач із таким email уже існує'));
  assert.ok(hook.includes('Не вдалося створити користувача'));
});

test('admin account is a dedicated route that reuses the operational account page', async () => {
  const [accountScreen, accountRoute, appLayout, accountPage] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminAccountScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/admin/account.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/components/WorkspaceAccountPage.tsx'),
  ]);

  assert.ok(accountRoute.includes('AdminAccountScreen'));
  assert.ok(appLayout.includes('name="admin/account"'));
  assert.ok(accountScreen.includes('<WorkspaceAccountPage'));
  assert.ok(accountScreen.includes('roleLabel="Адміністратор"'));
  assert.ok(accountScreen.includes('Особиста інформація адміністратора'));
  assert.ok(accountScreen.includes('Завершити поточну сесію адміністратора.'));
  assert.ok(accountScreen.includes('onBack={goBack}'));
  assert.ok(accountScreen.includes('router.canGoBack()'));
  assert.ok(accountScreen.includes("router.replace('/(app)/admin')"));
  assert.ok(accountPage.includes('onBack?(): void;'));
  assert.ok(accountPage.includes('Повернутися до робочого простору'));
});

test('admin account icons replace settings gears on every admin workspace', async () => {
  const [adminScreen, adminUsersScreen, adminVehiclesScreen, dispatcherScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/AdminUsersScreen.tsx',
    ),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehiclesScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
  ]);

  assert.ok(adminScreen.includes("router.push('/(app)/admin/account')"));
  assert.equal(
    (adminScreen.match(/onOpenAccount={openAdminAccount}/g) ?? []).length,
    4,
  );
  for (const source of [adminScreen, adminUsersScreen, adminVehiclesScreen, dispatcherScreen]) {
    assert.ok(source.includes('accessibilityLabel="Відкрити акаунт адміністратора"'));
  }
  assert.equal(adminScreen.includes('AdminSettingsModal'), false);
  assert.equal(adminScreen.includes('onOpenSettings'), false);
  assert.equal(adminUsersScreen.includes('gearshape'), false);
  assert.equal(adminVehiclesScreen.includes('gearshape'), false);
});

test('admin sign out uses the existing auth layer and replaces navigation history', async () => {
  const [accountScreen, authProvider, appLayout, mockAuthTest] =
    await Promise.all([
      readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminAccountScreen.tsx'),
      readRepositoryFile('apps/fleet-mobile/src/state/AuthProvider.tsx'),
      readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
      readRepositoryFile('apps/fleet-mobile/tests/mockAuthService.test.mjs'),
    ]);

  assert.ok(accountScreen.includes("from 'expo-router'"));
  assert.ok(accountScreen.includes('router.replace'));
  assert.ok(accountScreen.includes('signOut,'));
  assert.equal(
    (
      accountScreen.match(/signOut\(\{ activeShiftHandling: 'none' \}\)/g) ??
      []
    ).length,
    1,
  );
  assert.ok(accountScreen.includes('if (await signOut'));
  assert.ok(accountScreen.includes("router.replace('/')"));
  assert.ok(accountScreen.includes('<ConfirmModal'));
  assert.ok(accountScreen.includes('title="Вийти з акаунта?"'));
  assert.ok(authProvider.includes('await authService.logout(input)'));
  assert.ok(authProvider.includes("setState({ status: 'signed_out' })"));
  assert.ok(appLayout.includes('resolveAuthDestination(state)'));
  assert.ok(appLayout.includes('<Redirect href={destination} />'));
  assert.ok(
    mockAuthTest.includes('AuthService logout clears the private session'),
  );
});
