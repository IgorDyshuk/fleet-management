import { SymbolView } from 'expo-symbols';
import { type ReactNode, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, shadows } from '@/constants/theme';

import { AdminVehicleCard } from './AdminVehicleCard';
import {
  canUseAdminVehiclesCapability,
  type AdminVehiclesService,
  type VehicleStatus,
} from './adminVehiclesModel';
import { useAdminVehicles } from './useAdminVehicles';

type VehicleFilter = 'all' | VehicleStatus;

const vehicleFilters: readonly {
  accessibilityLabel: string;
  label: string;
  value: VehicleFilter;
}[] = [
  {
    accessibilityLabel: 'Показати всі борти',
    label: 'Усі',
    value: 'all',
  },
  {
    accessibilityLabel: 'Показати вільні борти',
    label: 'Вільні',
    value: 'available',
  },
  {
    accessibilityLabel: 'Показати борти у зміні',
    label: 'У зміні',
    value: 'in_use',
  },
  {
    accessibilityLabel: 'Показати борти на ремонті',
    label: 'Ремонт',
    value: 'maintenance',
  },
  {
    accessibilityLabel: 'Показати неактивні борти',
    label: 'Неактивні',
    value: 'inactive',
  },
] as const;

export function AdminVehiclesScreen({
  bottomPadding,
  onAddVehicle,
  onOpenSettings,
  onVehiclePress,
  reloadKey = 0,
  service,
}: {
  bottomPadding: number;
  reloadKey?: number;
  service: AdminVehiclesService;
  onAddVehicle(): void;
  onOpenSettings(): void;
  onVehiclePress?(vehicleId: string): void;
}) {
  const [selectedFilter, setSelectedFilter] = useState<VehicleFilter>('all');
  const listInput = useMemo(
    () => ({ status: selectedFilter }),
    [selectedFilter],
  );
  const { error, refresh, status, vehicles } = useAdminVehicles(
    service,
    listInput,
    reloadKey,
  );
  const isLoading = status === 'loading' && vehicles.length === 0;
  const isRefreshing = status === 'refreshing';
  const isError = status === 'error';
  const isEmpty = !isLoading && !error && vehicles.length === 0;
  const canCreate = canUseAdminVehiclesCapability(service, 'create');
  const emptyTitle =
    selectedFilter === 'all'
      ? 'Бортів поки немає'
      : 'Немає бортів із таким статусом';

  return (
    <View style={styles.screen}>
      <FlatList
        ListEmptyComponent={
          <>
            {isLoading ? (
              <AdminVehiclesStateCard title="Завантажуємо борти">
                <ActivityIndicator color={colors.primary} />
              </AdminVehiclesStateCard>
            ) : null}
            {isError && error ? (
              <AdminVehiclesStateCard
                actionLabel="Оновити"
                onAction={() => void refresh()}
                title="Не вдалося завантажити борти"
              >
                <Text style={styles.stateDescription}>
                  Перевірте підключення і повторіть спробу.
                </Text>
              </AdminVehiclesStateCard>
            ) : null}
            {isEmpty ? (
              <AdminVehiclesStateCard title={emptyTitle}>
                <Text style={styles.stateDescription}>
                  {selectedFilter === 'all'
                    ? 'Додані автомобілі з’являться тут.'
                    : 'Змініть фільтр або оновіть список.'}
                </Text>
              </AdminVehiclesStateCard>
            ) : null}
          </>
        }
        ListFooterComponent={<View style={{ height: bottomPadding + 18 }} />}
        ListHeaderComponent={
          <>
            <AdminVehiclesHeader
              canCreate={canCreate}
              onAddVehicle={onAddVehicle}
              onOpenSettings={onOpenSettings}
            />
            <AdminVehicleFilters
              selectedFilter={selectedFilter}
              setSelectedFilter={setSelectedFilter}
            />
          </>
        }
        contentContainerStyle={styles.content}
        data={vehicles}
        keyExtractor={(vehicle) => vehicle.id}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            onRefresh={() => void refresh()}
            refreshing={isRefreshing}
            tintColor={colors.primary}
          />
        }
        renderItem={({ item }) => (
          <AdminVehicleCard
            onPress={onVehiclePress}
            testID={`admin-vehicle-card-${item.id}`}
            vehicle={item}
          />
        )}
        ItemSeparatorComponent={VehicleCardSeparator}
        showsVerticalScrollIndicator={false}
        style={styles.list}
      />
    </View>
  );
}

function AdminVehiclesHeader({
  canCreate,
  onAddVehicle,
  onOpenSettings,
}: {
  canCreate: boolean;
  onAddVehicle(): void;
  onOpenSettings(): void;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        <Text maxFontSizeMultiplier={1.15} style={styles.title}>
          Борти
        </Text>
        <Text maxFontSizeMultiplier={1.2} style={styles.subtitle}>
          Контроль автомобілів
        </Text>
      </View>
      <View style={styles.headerActions}>
        {canCreate ? (
          <HeaderIconButton
            accessibilityLabel="Додати борт"
            fallback="+"
            icon={{ ios: 'plus', android: 'add', web: 'add' }}
            onPress={onAddVehicle}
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

function AdminVehicleFilters({
  selectedFilter,
  setSelectedFilter,
}: {
  selectedFilter: VehicleFilter;
  setSelectedFilter(filter: VehicleFilter): void;
}) {
  return (
    <View style={styles.filters}>
      {vehicleFilters.map((filter) => {
        const selected = filter.value === selectedFilter;
        return (
          <Pressable
            accessibilityLabel={filter.accessibilityLabel}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            key={filter.value}
            onPress={() => setSelectedFilter(filter.value)}
            style={({ pressed }) => [
              styles.filterChip,
              selected ? styles.filterChipSelected : styles.filterChipIdle,
              pressed && styles.pressed,
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.15}
              numberOfLines={1}
              style={[
                styles.filterText,
                selected ? styles.filterTextSelected : styles.filterTextIdle,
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

function VehicleCardSeparator() {
  return <View style={styles.cardSeparator} />;
}

function AdminVehiclesStateCard({
  actionLabel,
  children,
  onAction,
  title,
}: {
  children?: ReactNode;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.stateCard}>
      <Text maxFontSizeMultiplier={1.15} style={styles.stateTitle}>
        {title}
      </Text>
      {children ? <View style={styles.stateBody}>{children}</View> : null}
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
  screen: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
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
  filters: {
    flexDirection: 'row',
    gap: 5,
    paddingTop: 24,
    paddingBottom: 13,
  },
  filterChip: {
    flex: 1,
    minWidth: 0,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 4,
  },
  filterChipSelected: {
    backgroundColor: colors.primary,
    ...shadows.card,
  },
  filterChipIdle: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  filterText: {
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 14,
  },
  filterTextSelected: { color: colors.onPrimary },
  filterTextIdle: { color: colors.primary },
  cardSeparator: {
    height: 6,
  },
  stateCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 18,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  stateBody: {
    marginTop: 10,
    alignItems: 'center',
  },
  stateDescription: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    textAlign: 'center',
  },
  stateAction: {
    marginTop: 13,
    borderRadius: 999,
    backgroundColor: colors.primarySofter,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stateActionText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  pressed: { opacity: 0.78 },
});
