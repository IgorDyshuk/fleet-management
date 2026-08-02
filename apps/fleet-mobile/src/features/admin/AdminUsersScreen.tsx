import { SymbolView } from 'expo-symbols';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, shadows } from '@/constants/theme';

import {
  type AdminUserDisplayStatus,
  type AdminUserListItem,
  type AdminUsersPeopleFilter,
  type AdminUsersStatusFilter,
  type AdminUsersService,
  adminPeopleFilters,
  adminUserRoleLabels,
  adminUserStatusLabels,
  filterAdminUsers,
  formatAdminUserPhone,
  getAdminUserInitials,
  isAdminWorkerRole,
} from './adminUsersModel';
import type { AdminVehiclesService, VehicleDto } from './adminVehiclesModel';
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
  onOpenSettings(): void;
  onQueryChange(query: string): void;
  onFilterChange(filter: AdminUsersPeopleFilter): void;
  onUserPress(userId: string): void;
}

const statusTone: Record<
  AdminUserDisplayStatus,
  'danger' | 'muted' | 'success'
> = {
  inactive: 'muted',
  offline: 'muted',
  on_shift: 'success',
  online: 'success',
  password_change_required: 'danger',
};

export function AdminUsersScreen({
  bottomPadding,
  query,
  reloadKey,
  selectedFilter,
  vehicleReloadKey = 0,
  vehicleService,
  service,
  onAddUser,
  onOpenSettings,
  onQueryChange,
  onFilterChange,
  onUserPress,
}: AdminUsersScreenProps) {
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

  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        { paddingBottom: bottomPadding + 18 },
      ]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          onRefresh={() => {
            void Promise.all([refresh(), refreshVehicles()]);
          }}
          refreshing={isRefreshing}
          tintColor={colors.primary}
        />
      }
      showsVerticalScrollIndicator={false}
      style={styles.scroll}
    >
      <AdminUsersHeader
        canCreate={!service.isReadOnly}
        onAddUser={onAddUser}
        onOpenSettings={onOpenSettings}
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

      {!isLoading && !error && filteredUsers.length > 0 ? (
        <View style={styles.listCard}>
          {filteredUsers.map((user, index) => (
            <AdminUserRow
              isLast={index === filteredUsers.length - 1}
              key={user.id}
              onPress={() => onUserPress(user.id)}
              user={user}
              vehicle={vehicleByDriverId.get(user.id) ?? null}
            />
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

function AdminUsersHeader({
  canCreate,
  onAddUser,
  onOpenSettings,
}: {
  canCreate: boolean;
  onAddUser(): void;
  onOpenSettings(): void;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        <Text maxFontSizeMultiplier={1.15} style={styles.title}>
          Люди
        </Text>
        <Text maxFontSizeMultiplier={1.2} style={styles.subtitle}>
          Керування користувачами
        </Text>
      </View>
      <View style={styles.headerActions}>
        {canCreate ? (
          <HeaderIconButton
            accessibilityLabel="Додати користувача"
            fallback="+"
            icon={{ ios: 'plus', android: 'add', web: 'add' }}
            onPress={onAddUser}
          />
        ) : null}
        <HeaderIconButton
          accessibilityLabel="Відкрити налаштування"
          fallback="⚙"
          icon={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
          onPress={onOpenSettings}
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
  return (
    <View accessibilityRole="tablist" style={styles.filters}>
      {adminPeopleFilters.map((filter) => {
        const isActive = selectedFilter === filter.value;
        return (
          <Pressable
            accessibilityLabel={`Фільтр користувачів: ${filter.label}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            key={filter.value}
            onPress={() => setSelectedFilter(filter.value)}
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
    </View>
  );
}

function AdminUserRow({
  isLast,
  onPress,
  user,
  vehicle,
}: {
  isLast: boolean;
  onPress(): void;
  user: AdminUserListItem;
  vehicle: VehicleDto | null;
}) {
  const roleLabel = isAdminWorkerRole(user.role)
    ? adminUserRoleLabels[user.role]
    : '';
  const contact =
    formatAdminUserPhone(user.phone) ?? user.email ?? 'Контакт не вказано';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.userRow,
        !isLast && styles.rowDivider,
        pressed && styles.pressed,
      ]}
    >
      <UserAvatar fullName={user.fullName} url={user.avatarUrl} />
      <View style={styles.userCopy}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={styles.userName}>
          {user.fullName}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={styles.userRole}>
          {roleLabel}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.userContact}>
          {contact}
        </Text>
        {vehicle ? (
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={styles.userVehicle}
          >
            Борт: {vehicle.registrationNumber}
          </Text>
        ) : null}
      </View>
      <AdminUserStatusBadge status={user.status} />
      <Text style={styles.userChevron}>›</Text>
    </Pressable>
  );
}

function UserAvatar({
  fullName,
  url,
}: {
  fullName: string;
  url: string | null;
}) {
  const [hasImageError, setHasImageError] = useState(false);
  const imageUrl = url && !hasImageError ? url : null;

  return (
    <View style={styles.avatar}>
      {imageUrl ? (
        <Image
          accessibilityIgnoresInvertColors
          onError={() => setHasImageError(true)}
          source={{ uri: imageUrl }}
          style={styles.avatarImage}
        />
      ) : (
        <Text maxFontSizeMultiplier={1.1} style={styles.avatarInitials}>
          {getAdminUserInitials(fullName)}
        </Text>
      )}
    </View>
  );
}

function AdminUserStatusBadge({
  status,
}: {
  status: AdminUserDisplayStatus;
}) {
  const tone = statusTone[status];

  return (
    <View
      style={[
        styles.statusBadge,
        tone === 'success' && styles.statusBadgeSuccess,
        tone === 'danger' && styles.statusBadgeDanger,
        tone === 'muted' && styles.statusBadgeMuted,
      ]}
    >
      <Text
        maxFontSizeMultiplier={1.1}
        numberOfLines={2}
        style={[
          styles.statusText,
          tone === 'success' && styles.statusTextSuccess,
          tone === 'danger' && styles.statusTextDanger,
          tone === 'muted' && styles.statusTextMuted,
        ]}
      >
        {adminUserStatusLabels[status]}
      </Text>
    </View>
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
    paddingTop: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 14,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  title: {
    color: colors.primary,
    fontSize: 30,
    fontWeight: '800',
    lineHeight: 36,
  },
  subtitle: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  headerButton: {
    width: 40,
    height: 40,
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
    marginTop: 20,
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
  filters: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 12,
  },
  filter: {
    flex: 1,
    minHeight: 31,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 6,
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
  listCard: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
    ...shadows.card,
  },
  userRow: {
    minHeight: 74,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
  },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  avatar: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 99,
    backgroundColor: colors.primarySoft,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  userCopy: { flex: 1, minWidth: 0 },
  userName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 17,
  },
  userRole: {
    marginTop: 2,
    color: colors.primaryText,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
  },
  userContact: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 14,
  },
  userVehicle: {
    marginTop: 2,
    color: colors.info,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
  },
  statusBadge: {
    maxWidth: 94,
    minHeight: 26,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  statusBadgeSuccess: { backgroundColor: colors.successSoft },
  statusBadgeDanger: { backgroundColor: colors.dangerSoft },
  statusBadgeMuted: { backgroundColor: colors.surfaceMuted },
  statusText: {
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
    textAlign: 'center',
  },
  statusTextSuccess: { color: colors.successStrong },
  statusTextDanger: { color: colors.danger },
  statusTextMuted: { color: colors.textMuted },
  userChevron: {
    flexShrink: 0,
    width: 10,
    color: colors.textSecondary,
    fontSize: 19,
    fontWeight: '400',
    lineHeight: 19,
  },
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
