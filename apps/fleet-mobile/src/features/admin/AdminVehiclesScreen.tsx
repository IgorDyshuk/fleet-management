import { FilterScrollView } from '@/components/ui/FilterScrollView';
import { SymbolView } from 'expo-symbols';
import { type ReactNode, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AdminVehicleCard } from './AdminVehicleCard';
import { useAdminVehicles } from './useAdminVehicles';
import { colors, shadows } from '@/constants/theme';
import { LogistVehicleResourceCard } from '@/features/logist/LogistVehicleResourceCard';
import {
  getLogistResourceSections,
  type LogistVehicleResourceItem,
} from '@/features/logist/logistResourcesModel';
import { useLogistResources } from '@/features/logist/useLogistResources';

import {
  canUseAdminVehiclesCapability,
  type AdminVehiclesService,
  type VehicleStatus,
} from './adminVehiclesModel';

type VehicleFilter = 'all' | 'archived' | VehicleStatus;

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
  {
    accessibilityLabel: 'Показати архівні борти',
    label: 'Архів',
    value: 'archived',
  },
] as const;

const normalizeVehicleQuery = (value: string) =>
  value.trim().toLocaleLowerCase('uk-UA').replace(/\s+/g, ' ');

const matchesVehicleQuery = (
  item: LogistVehicleResourceItem,
  query: string,
) => {
  const normalizedQuery = normalizeVehicleQuery(query);
  if (!normalizedQuery) {
    return true;
  }

  return [item.model, item.vehicle.plateNumber, item.driver?.fullName ?? '']
    .map(normalizeVehicleQuery)
    .some((value) => value.includes(normalizedQuery));
};

const matchesVehicleFilter = (
  item: LogistVehicleResourceItem,
  filter: VehicleFilter,
) => {
  if (filter === 'all') return true;
  if (filter === 'available') {
    return item.statusTone === 'success' && item.currentOrder === null;
  }
  if (filter === 'in_use') {
    return Boolean(item.shift) && !item.isRepair;
  }
  if (filter === 'maintenance') return item.isRepair;
  return item.operationalLabel === 'Неактивний';
};

const sectionTitles = {
  free: 'Вільні',
  working: 'Виконують замовлення',
  broken: 'Несправні',
} as const;

interface VehicleListSection {
  data: readonly LogistVehicleResourceItem[];
  key: keyof typeof sectionTitles | 'filtered';
}

export function AdminVehiclesScreen({
  bottomPadding,
  onAddVehicle,
  onOpenAccount,
  onQueryChange,
  onVehiclePress,
  query,
  reloadKey = 0,
  service,
}: {
  bottomPadding: number;
  reloadKey?: number;
  service: AdminVehiclesService;
  onAddVehicle(): void;
  onOpenAccount(): void;
  onQueryChange(query: string): void;
  onVehiclePress?(vehicleId: string): void;
  query: string;
}) {
  const [selectedFilter, setSelectedFilter] = useState<VehicleFilter>('all');
  const resources = useLogistResources(reloadKey);
  const filteredItems = useMemo(
    () =>
      resources.items.filter(
        (item) =>
          matchesVehicleQuery(item, query) &&
          matchesVehicleFilter(item, selectedFilter),
      ),
    [query, resources.items, selectedFilter],
  );
  const sections = useMemo<VehicleListSection[]>(() => selectedFilter === 'all'
    ? getLogistResourceSections(filteredItems)
      .filter((section) => section.items.length > 0)
      .map((section) => ({ data: section.items, key: section.key }))
    : [{ data: filteredItems, key: 'filtered' as const }], [filteredItems, selectedFilter]);
  const isEmpty =
    !resources.isInitialLoading && !resources.error && filteredItems.length === 0;
  const canCreate = canUseAdminVehiclesCapability(service, 'create');
  const emptyTitle = query
    ? 'Нічого не знайдено'
    : selectedFilter === 'all'
      ? 'Бортів поки немає'
      : 'Немає бортів із таким статусом';

  if (selectedFilter === 'archived') return <ArchivedVehiclesList bottomPadding={bottomPadding} service={service} query={query} reloadKey={reloadKey} onVehiclePress={onVehiclePress} header={<>
    <AdminVehiclesTopActions canCreate={canCreate} onAddVehicle={onAddVehicle} onOpenAccount={onOpenAccount} />
    <AdminVehiclesSearch query={query} setQuery={onQueryChange} />
    <AdminVehicleFilters selectedFilter={selectedFilter} setSelectedFilter={setSelectedFilter} />
  </>} />;

  return (
    <SectionList
      contentContainerStyle={[
        styles.content,
        { paddingBottom: bottomPadding + 18 },
      ]}
      initialNumToRender={10}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(item) => item.id}
      ListHeaderComponent={<>
        <AdminVehiclesTopActions
          canCreate={canCreate}
          onAddVehicle={onAddVehicle}
          onOpenAccount={onOpenAccount}
        />
        <AdminVehiclesSearch query={query} setQuery={onQueryChange} />
        <AdminVehicleFilters
          selectedFilter={selectedFilter}
          setSelectedFilter={setSelectedFilter}
        />
        {resources.isInitialLoading ? (
          <AdminVehiclesStateCard title="Завантажуємо борти">
            <ActivityIndicator color={colors.primary} />
          </AdminVehiclesStateCard>
        ) : null}
        {!resources.isInitialLoading && resources.error ? (
          <AdminVehiclesStateCard
            actionLabel="Оновити"
            onAction={() => void resources.refresh()}
            title="Не вдалося завантажити борти"
          >
            <Text style={styles.stateDescription}>
              Перевірте підключення і повторіть спробу.
            </Text>
          </AdminVehiclesStateCard>
        ) : null}
        {isEmpty ? (
          <AdminVehiclesStateCard
            actionLabel={query ? 'Очистити пошук' : undefined}
            onAction={query ? () => onQueryChange('') : undefined}
            title={emptyTitle}
          >
            <Text style={styles.stateDescription}>
              {query
                ? 'Змініть пошук або виберіть інший фільтр.'
                : selectedFilter === 'all'
                  ? 'Додані автомобілі з’являться тут.'
                  : 'Змініть фільтр або оновіть список.'}
            </Text>
          </AdminVehiclesStateCard>
        ) : null}
      </>}
      maxToRenderPerBatch={8}
      refreshControl={
        <RefreshControl
          onRefresh={() => void resources.refresh()}
          refreshing={resources.isRefreshing}
          tintColor={colors.primary}
        />
      }
      renderItem={({ item }) => (
        <View style={styles.virtualizedVehicleCard}>
          <LogistVehicleResourceCard
            item={item}
            onPress={() => onVehiclePress?.(item.id)}
            testID={`admin-vehicle-card-${item.id}`}
          />
        </View>
      )}
      renderSectionHeader={({ section }) => selectedFilter === 'all' && section.key !== 'filtered' ? (
        <View style={styles.statusSectionHeader}>
          <Text style={styles.statusSectionTitle}>
            {sectionTitles[section.key]} ({section.data.length})
          </Text>
          <View style={styles.statusSectionRule} />
        </View>
      ) : <View style={styles.filteredSectionSpacer} />}
      sections={!resources.isInitialLoading && !resources.error ? sections : []}
      showsVerticalScrollIndicator={false}
      stickySectionHeadersEnabled={false}
      style={styles.scroll}
      windowSize={7}
    />
  );
}

function ArchivedVehiclesList({ bottomPadding, service, query, reloadKey, onVehiclePress, header }: {
  bottomPadding: number; service: AdminVehiclesService; query: string; reloadKey: number; onVehiclePress?: (id: string) => void; header: ReactNode;
}) {
  const input = useMemo(() => ({ archiveState: 'archived' as const, query }), [query]);
  const { vehicles, status, refresh } = useAdminVehicles(service, input, reloadKey);
  return <SectionList
    style={styles.scroll}
    contentContainerStyle={[styles.content, { paddingBottom: bottomPadding + 18 }]}
    sections={status === 'loading' || status === 'error' ? [] : [{ data: vehicles }]}
    keyExtractor={(item) => item.id}
    ListHeaderComponent={<>{header}<Text style={styles.statusSectionTitle}>Архів бортів</Text>
      {status === 'loading' ? <ActivityIndicator color={colors.primary} /> : null}
      {status === 'error' ? <AdminVehiclesStateCard title="Не вдалося завантажити архів" actionLabel="Оновити" onAction={() => void refresh()} /> : null}
      {status === 'success' && vehicles.length === 0 ? <AdminVehiclesStateCard title={query ? 'Нічого не знайдено' : 'Архів порожній'} /> : null}
    </>}
    renderItem={({ item }) => <View style={styles.virtualizedVehicleCard}><AdminVehicleCard vehicle={item} onPress={onVehiclePress} /></View>}
    refreshControl={<RefreshControl refreshing={status === 'refreshing'} onRefresh={() => void refresh()} tintColor={colors.primary} />}
    stickySectionHeadersEnabled={false}
  />;
}

function AdminVehiclesTopActions({
  canCreate,
  onAddVehicle,
  onOpenAccount,
}: {
  canCreate: boolean;
  onAddVehicle(): void;
  onOpenAccount(): void;
}) {
  return (
    <View style={styles.topActions}>
      <Text maxFontSizeMultiplier={1.15} style={styles.pageTitle}>
        Борти
      </Text>
      <View style={styles.topActionsGroup}>
        {canCreate ? (
          <HeaderIconButton
            accessibilityLabel="Додати борт"
            fallback="+"
            icon={{ ios: 'plus', android: 'add', web: 'add' }}
            onPress={onAddVehicle}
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

function AdminVehiclesSearch({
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
        accessibilityLabel="Пошук бортів"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="never"
        onChangeText={setQuery}
        placeholder="Пошук за назвою, номером або водієм"
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        style={styles.searchInput}
        value={query}
      />
      {query ? (
        <Pressable
          accessibilityLabel="Очистити пошук бортів"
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
      style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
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
    <FilterScrollView
      accessibilityRole="tablist"
      contentContainerStyle={styles.filtersContent}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.filtersScroll}
    >
      {vehicleFilters.map((filter) => {
        const selected = filter.value === selectedFilter;
        return (
          <Pressable
            accessibilityLabel={filter.accessibilityLabel}
            accessibilityRole="tab"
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
    </FilterScrollView>
  );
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
    gap: 5,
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
    gap: 7,
    paddingHorizontal: 1,
    paddingVertical: 2,
  },
  filterChip: {
    flexShrink: 0,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 12,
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
  statusSection: { gap: 9, marginTop: 10 },
  statusSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 18,
    marginBottom: 9,
  },
  filteredSectionSpacer: { height: 18 },
  statusSectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  statusSectionRule: {
    flex: 1,
    height: 1,
    backgroundColor: colors.divider,
  },
  statusSectionCards: { gap: 11 },
  filteredCards: { gap: 11, marginTop: 10 },
  virtualizedVehicleCard: { marginBottom: 11 },
  stateCard: {
    alignItems: 'center',
    marginTop: 10,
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
