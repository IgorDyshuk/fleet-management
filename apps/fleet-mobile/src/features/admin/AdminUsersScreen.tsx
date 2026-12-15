import { FilterScrollView } from '@/components/ui/FilterScrollView';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, shadows } from '@/constants/theme';
import { getFilterScrollOffset } from '@/components/ui/filterScroll';

import {
  type AdminUsersPeopleFilter,
  type AdminUsersStatusFilter,
  type AdminUsersService,
  adminPeopleFilters,
  filterAdminUsers,
} from './adminUsersModel';
import type { AdminVehiclesService, VehicleDto } from './adminVehiclesModel';
import { AdminUserRow, type AdminUserListEntry } from './AdminUserList';
import { useAdminUsers } from './useAdminUsers';
import { useAdminVehicles } from './useAdminVehicles';

interface AdminUsersScreenProps {
  bottomPadding: number;
  query: string;
  reloadKey: number;
  selectedFilter: AdminUsersPeopleFilter;
  vehicleReloadKey?: number;
  vehicleService: AdminVehiclesService;
  service: AdminUsersService;
  onAddUser(): void;
  onOpenAccount(): void;
  onQueryChange(query: string): void;
  onFilterChange(filter: AdminUsersPeopleFilter): void;
  onUserPress(userId: string): void;
}

export function AdminUsersScreen({
  bottomPadding,
  query,
  reloadKey,
  selectedFilter,
  vehicleReloadKey = 0,
  vehicleService,
  service,
  onAddUser,
  onOpenAccount,
  onQueryChange,
  onFilterChange,
  onUserPress,
}: AdminUsersScreenProps) {
  const listRef = useRef<FlatList<AdminUserListEntry>>(null);
  const selectedRole = selectedFilter === 'inactive' ? 'all' : selectedFilter;
  const selectedStatus: Extract<
    AdminUsersStatusFilter,
    'active' | 'inactive'
  > = selectedFilter === 'inactive' ? 'inactive' : 'active';
  const readQuery = useMemo(
    () => ({ query, role: selectedRole, status: selectedStatus }),
    [query, selectedRole, selectedStatus],
  );
  const { error, refresh, status, users } = useAdminUsers(
    service,
    readQuery,
    reloadKey,
    undefined,
    300,
  );
  const allVehiclesQuery = useMemo(() => ({ status: 'all' as const }), []);
  const {
    refresh: refreshVehicles,
    status: vehiclesStatus,
    vehicles,
  } = useAdminVehicles(
    vehicleService,
    allVehiclesQuery,
    vehicleReloadKey,
  );
  const vehicleByDriverId = useMemo(() => {
    const assignments = new Map<string, VehicleDto>();
    vehicles.forEach((vehicle) => {
      if (vehicle.activeShift === null) {
        return;
      }
      const driverId = vehicle.assignedDriver?.id.trim();
      if (driverId) {
        assignments.set(driverId, vehicle);
      }
    });
    return assignments;
  }, [vehicles]);
  const filteredUsers = useMemo(
    () =>
      filterAdminUsers({
        query,
        role: selectedRole,
        status: selectedStatus,
        users,
      }),
    [query, selectedRole, selectedStatus, users],
  );
  const isLoading = status === 'loading' && users.length === 0;
  const isError = status === 'error';
  const isRefreshing =
    status === 'refreshing' || vehiclesStatus === 'refreshing';
  const isEmpty = !isLoading && !error && filteredUsers.length === 0;
  const entries = useMemo<AdminUserListEntry[]>(() => filteredUsers.map((user) => ({
    user,
    vehicle: vehicleByDriverId.get(user.id) ?? null,
  })), [filteredUsers, vehicleByDriverId]);

  useEffect(() => {
    listRef.current?.scrollToOffset({ animated: false, offset: 0 });
  }, [query, selectedFilter]);

  return (
    <FlatList
      contentContainerStyle={[
        styles.content,
        { paddingBottom: bottomPadding + 18 },
      ]}
      data={!isLoading && !error ? entries : []}
      initialNumToRender={12}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(entry) => entry.user.id}
      ListHeaderComponent={<>
        <AdminUsersTopActions
          canCreate={!service.isReadOnly}
          onAddUser={onAddUser}
          onOpenAccount={onOpenAccount}
        />
        <AdminUsersSearch query={query} setQuery={onQueryChange} />
        <AdminPeopleFilters
          selectedFilter={selectedFilter}
          setSelectedFilter={onFilterChange}
        />
        {isLoading ? (
          <AdminUsersStateCard title="Завантажуємо користувачів">
            <ActivityIndicator color={colors.primary} />
          </AdminUsersStateCard>
        ) : null}
        {isError && error ? (
          <AdminUsersStateCard
            actionLabel="Оновити"
            onAction={() => void refresh()}
            title="Не вдалося завантажити людей"
          >
            <Text style={styles.stateDescription}>
              Перевірте підключення і повторіть спробу.
            </Text>
          </AdminUsersStateCard>
        ) : null}
        {isEmpty ? (
          <AdminUsersStateCard
            actionLabel={query ? 'Очистити пошук' : undefined}
            onAction={query ? () => onQueryChange('') : undefined}
            title="Нічого не знайдено"
          >
            <Text style={styles.stateDescription}>
              Змініть пошук або виберіть інший фільтр.
            </Text>
          </AdminUsersStateCard>
        ) : null}
      </>}
      maxToRenderPerBatch={10}
      ref={listRef}
      refreshControl={
        <RefreshControl
          onRefresh={() => {
            void Promise.all([refresh(), refreshVehicles()]);
          }}
          refreshing={isRefreshing}
          tintColor={colors.primary}
        />
      }
      renderItem={({ index, item }) => (
        <AdminUserRow
          isFirst={index === 0}
          isLast={index === entries.length - 1}
          onPress={() => onUserPress(item.user.id)}
          user={item.user}
          vehicle={item.vehicle}
          virtualized
        />
      )}
      showsVerticalScrollIndicator={false}
      style={styles.scroll}
      windowSize={7}
    />
  );
}

function AdminUsersTopActions({
  canCreate,
  onAddUser,
  onOpenAccount,
}: {
  canCreate: boolean;
  onAddUser(): void;
  onOpenAccount(): void;
}) {
  return (
    <View style={styles.topActions}>
      <Text maxFontSizeMultiplier={1.15} style={styles.pageTitle}>
        Люди
      </Text>
      <View style={styles.topActionsGroup}>
        {canCreate ? (
          <HeaderIconButton
            accessibilityLabel="Додати користувача"
            fallback="+"
            icon={{ ios: 'plus', android: 'add', web: 'add' }}
            onPress={onAddUser}
          />
        ) : null}
        <HeaderIconButton
          accessibilityLabel="Відкрити акаунт адміністратора"
          fallback="●"
          icon={{
            ios: 'person.crop.circle',
            android: 'account_circle',
            web: 'person',
          }}
          onPress={onOpenAccount}
        />
      </View>
    </View>
  );
}

function HeaderIconButton({
  accessibilityLabel,
  fallback,
  icon,
  onPress,
}: {
  accessibilityLabel: string;
  fallback: string;
  icon: React.ComponentProps<typeof SymbolView>['name'];
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerButton,
        pressed && styles.pressed,
      ]}
    >
      <SymbolView
        fallback={<Text style={styles.headerButtonFallback}>{fallback}</Text>}
        name={icon}
        size={21}
        tintColor={colors.primary}
      />
    </Pressable>
  );
}

function AdminUsersSearch({
  query,
  setQuery,
}: {
  query: string;
  setQuery(query: string): void;
}) {
  return (
    <View style={styles.searchBox}>
      <SymbolView
        fallback={<Text style={styles.searchIconFallback}>⌕</Text>}
        name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
        size={17}
        tintColor={colors.textSecondary}
      />
      <TextInput
        accessibilityLabel="Пошук користувачів"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="never"
        onChangeText={setQuery}
        placeholder="Пошук за ім’ям, телефоном або email"
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        style={styles.searchInput}
        value={query}
      />
      {query ? (
        <Pressable
          accessibilityLabel="Очистити пошук"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => setQuery('')}
          style={({ pressed }) => [
            styles.clearSearchButton,
            pressed && styles.pressed,
          ]}
        >
          <SymbolView
            fallback={<Text style={styles.clearSearchFallback}>×</Text>}
            name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }}
            size={17}
            tintColor={colors.textSecondary}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

function AdminPeopleFilters({
  selectedFilter,
  setSelectedFilter,
}: {
  selectedFilter: AdminUsersPeopleFilter;
  setSelectedFilter(filter: AdminUsersPeopleFilter): void;
}) {
  const filtersScrollRef = useRef<ScrollView>(null);
  const filterLayouts = useRef<Partial<Record<AdminUsersPeopleFilter, number>>>({});
  const scrollMetrics = useRef({ contentWidth: 0, viewportWidth: 0, offset: 0 });

  const selectFilter = (filter: AdminUsersPeopleFilter) => {
    setSelectedFilter(filter);
    const chipX = filterLayouts.current[filter];
    if (chipX === undefined) return;
    const { contentWidth, viewportWidth, offset } = scrollMetrics.current;
    const target = getFilterScrollOffset(chipX, viewportWidth, contentWidth, offset);
    if (target !== null) {
      filtersScrollRef.current?.scrollTo({ animated: true, x: target, y: 0 });
    }
  };

  return (
    <FilterScrollView
      accessibilityRole="tablist"
      ref={filtersScrollRef}
      onLayout={(event) => {
        scrollMetrics.current.viewportWidth = event.nativeEvent.layout.width;
      }}
      onContentSizeChange={(width) => {
        scrollMetrics.current.contentWidth = width;
      }}
      onScroll={(event) => {
        scrollMetrics.current.offset = event.nativeEvent.contentOffset.x;
      }}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.filtersContent}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.filtersScroll}
    >
      {adminPeopleFilters.map((filter) => {
        const isActive = selectedFilter === filter.value;
        return (
          <Pressable
            accessibilityLabel={`Фільтр користувачів: ${filter.label}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            key={filter.value}
            onLayout={(event) => {
              filterLayouts.current[filter.value] = event.nativeEvent.layout.x;
            }}
            onPress={() => selectFilter(filter.value)}
            style={({ pressed }) => [
              styles.filter,
              isActive ? styles.filterActive : styles.filterInactive,
              pressed && styles.pressed,
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.15}
              numberOfLines={1}
              style={[
                styles.filterText,
                isActive ? styles.filterTextActive : styles.filterTextInactive,
              ]}
            >
              {filter.label}
            </Text>
          </Pressable>
        );
      })}
    </FilterScrollView>
  );
}

function AdminUsersStateCard({
  actionLabel,
  children,
  onAction,
  title,
}: {
  actionLabel?: string;
  children: React.ReactNode;
  onAction?: () => void;
  title: string;
}) {
  return (
    <View style={styles.stateCard}>
      <Text maxFontSizeMultiplier={1.15} style={styles.stateTitle}>
        {title}
      </Text>
      <View style={styles.stateBody}>{children}</View>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => [
            styles.stateAction,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.stateActionText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  topActionsGroup: {
    flexDirection: 'row',
    gap: 8,
  },
  headerButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  headerButtonFallback: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
  },
  searchBox: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 17,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
  },
  searchIconFallback: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '800',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    paddingVertical: 9,
  },
  clearSearchButton: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearSearchFallback: {
    color: colors.textSecondary,
    fontSize: 17,
    fontWeight: '800',
  },
  filtersScroll: {
    flexGrow: 0,
    marginTop: 8,
  },
  filtersContent: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 1,
    paddingVertical: 2,
  },
  filter: {
    flexShrink: 0,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
  },
  filterActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  filterInactive: {
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  filterText: {
    fontSize: 11,
    fontWeight: '800',
  },
  filterTextActive: { color: colors.onPrimary },
  filterTextInactive: { color: colors.textSecondary },
  stateCard: {
    alignItems: 'center',
    marginTop: 18,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 18,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
  },
  stateBody: { marginTop: 9 },
  stateDescription: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  stateAction: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stateActionText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
  },
  pressed: { opacity: 0.78 },
});
