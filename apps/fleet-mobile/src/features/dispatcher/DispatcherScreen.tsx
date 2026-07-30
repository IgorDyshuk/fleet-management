import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  ReduceMotion,
  runOnJS,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import {
  MobileWorkspaceTabBar,
  type MobileWorkspaceTab,
} from "@/components/navigation/MobileWorkspaceTabBar";
import {
  APP_PAGE_TRANSITION_DURATION_MS,
  APP_PAGE_TRANSITION_EASING,
} from "@/constants/motion";
import { colors, shadows } from "@/constants/theme";
import type {
  OrderListItem,
  OrderOperationType,
  OrderPriority,
  OrderServiceClass,
  OrderStatus,
} from "@/services/orders/ordersModel";
import { useAppServices } from "@/state/AppServicesProvider";

import {
  filterAndSortOrders,
  isOrderOverdue,
  type DispatcherStatusFilter,
} from "./dispatcherOrdersModel";
import { useDispatcherOrders } from "./useDispatcherOrders";

const DISPATCHER_TABS = [
  {
    accessibilityLabel: "Відкрити замовлення",
    fallback: "☑",
    icon: {
      android: "assignment",
      ios: "list.bullet.rectangle",
      web: "assignment",
    },
    key: "orders",
    label: "Замовлення",
  },
  {
    accessibilityLabel: "Відкрити акаунт",
    fallback: "●",
    icon: { android: "person", ios: "person.crop.circle", web: "person" },
    key: "account",
    label: "Акаунт",
  },
] as const satisfies readonly MobileWorkspaceTab[];

const FILTERS: readonly {
  key: DispatcherStatusFilter;
  label: string;
  dot: string;
}[] = [
  { dot: colors.primary, key: "all", label: "Усі" },
  { dot: colors.warningAccent, key: "waiting", label: "Очікують" },
  { dot: colors.info, key: "assigned", label: "Призначені" },
  { dot: colors.success, key: "in_progress", label: "Виконуються" },
  { dot: colors.primaryElevated, key: "completed", label: "Завершені" },
  { dot: colors.borderInteractive, key: "cancelled", label: "Скасовані" },
];

const operationLabels: Record<OrderOperationType, string> = {
  cemetery_procession: "Процесія на кладовище",
  cremation_transit: "Транзит на кремацію",
  home_carry_out: "Винос з дому",
  mortuary_pickup: "Забір у морг",
};

const statusLabels: Record<OrderStatus, string> = {
  assigned: "Виконавців призначено",
  cancelled: "Скасовано",
  completed: "Завершено",
  created: "Створено",
  in_progress: "Виконується",
  waiting_logist: "Очікує логіста",
};

const priorityLabels: Record<OrderPriority, string> = {
  planned: "Планово",
  urgent: "Терміново",
};

const classLabels: Record<OrderServiceClass, string> = {
  standard: "Стандарт",
  vip: "VIP",
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Europe/Kyiv",
    year: "numeric",
  }).format(new Date(value));

const formatTime = (value: string) =>
  new Intl.DateTimeFormat("uk-UA", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Kyiv",
  }).format(new Date(value));

export function DispatcherScreen() {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const { ordersService } = useAppServices();
  const ordersState = useDispatcherOrders(ordersService);
  const pagerRef = useAnimatedRef<Animated.ScrollView>();
  const activeTabIndexRef = useRef(0);
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [isPagerTransitioning, setIsPagerTransitioning] = useState(false);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const [query, setQuery] = useState("");
  const [selectedFilter, setSelectedFilter] =
    useState<DispatcherStatusFilter>("all");
  const tabProgress = useSharedValue(0);
  const tabTransitioning = useSharedValue(false);

  const setTabTransitioning = useCallback((next: boolean) => {
    setIsPagerTransitioning((current) => (current === next ? current : next));
  }, []);

  const setTabIndex = useCallback(
    (nextIndex: number) => {
      const boundedIndex = Math.max(
        0,
        Math.min(nextIndex, DISPATCHER_TABS.length - 1),
      );
      if (viewportWidth <= 0 || boundedIndex === activeTabIndexRef.current) {
        return;
      }

      activeTabIndexRef.current = boundedIndex;
      setActiveTabIndex(boundedIndex);
      // eslint-disable-next-line react-hooks/immutability
      tabTransitioning.value = true;
      setIsPagerTransitioning(true);
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = withTiming(
        boundedIndex,
        {
          duration: APP_PAGE_TRANSITION_DURATION_MS,
          easing: APP_PAGE_TRANSITION_EASING,
          reduceMotion: ReduceMotion.System,
        },
        (finished) => {
          if (finished) {
            tabTransitioning.value = false;
            runOnJS(setTabTransitioning)(false);
          }
        },
      );
    },
    [setTabTransitioning, tabProgress, tabTransitioning, viewportWidth],
  );

  useEffect(() => {
    if (viewportWidth <= 0) {
      return;
    }

    pagerRef.current?.scrollTo({
      animated: false,
      x: activeTabIndexRef.current * viewportWidth,
      y: 0,
    });
    // eslint-disable-next-line react-hooks/immutability
    tabProgress.value = activeTabIndexRef.current;
  }, [pagerRef, tabProgress, viewportWidth]);

  useAnimatedReaction(
    () => ({
      offset: tabProgress.value * viewportWidth,
      transitioning: tabTransitioning.value,
    }),
    ({ offset, transitioning }) => {
      if (transitioning) {
        scrollTo(pagerRef, offset, 0, false);
      }
    },
    [viewportWidth],
  );

  const handlePagerScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (viewportWidth > 0 && !tabTransitioning.value) {
        // eslint-disable-next-line react-hooks/immutability
        tabProgress.value = Math.max(
          0,
          Math.min(
            event.contentOffset.x / viewportWidth,
            DISPATCHER_TABS.length - 1,
          ),
        );
      }
    },
  });

  const handlePagerMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (viewportWidth <= 0 || isPagerTransitioning) {
        return;
      }
      const nextIndex = Math.max(
        0,
        Math.min(
          Math.round(event.nativeEvent.contentOffset.x / viewportWidth),
          DISPATCHER_TABS.length - 1,
        ),
      );
      activeTabIndexRef.current = nextIndex;
      setActiveTabIndex(nextIndex);
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = nextIndex;
    },
    [isPagerTransitioning, tabProgress, viewportWidth],
  );

  const visibleOrders = useMemo(() => {
    return filterAndSortOrders(ordersState.orders, selectedFilter, query);
  }, [ordersState.orders, query, selectedFilter]);

  const openCreateOrder = useCallback(() => {
    Alert.alert(
      "Нове замовлення",
      "Створення замовлення буде реалізовано наступним етапом.",
      [{ text: "Зрозуміло" }],
    );
  }, []);

  const openOrderDetails = useCallback((_orderId: string) => {
    Alert.alert(
      "Замовлення",
      "Детальна сторінка замовлення буде реалізована наступним етапом.",
      [{ text: "Зрозуміло" }],
    );
  }, []);

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <View style={styles.workspace}>
        <View style={styles.pagesViewport}>
          <Animated.ScrollView
            automaticallyAdjustContentInsets={false}
            contentContainerStyle={{
              width: viewportWidth * DISPATCHER_TABS.length,
            }}
            contentInsetAdjustmentBehavior="never"
            directionalLockEnabled
            horizontal
            keyboardShouldPersistTaps="handled"
            onMomentumScrollEnd={handlePagerMomentumEnd}
            onScroll={handlePagerScroll}
            pagingEnabled
            ref={pagerRef}
            scrollEnabled={!isPagerTransitioning}
            scrollEventThrottle={16}
            showsHorizontalScrollIndicator={false}
            style={styles.pager}
          >
            <View
              accessibilityElementsHidden={activeTabIndex !== 0}
              importantForAccessibility={
                activeTabIndex === 0 ? "auto" : "no-hide-descendants"
              }
              pointerEvents={activeTabIndex === 0 ? "auto" : "none"}
              style={[styles.page, { width: viewportWidth }]}
            >
              <OrdersPage
                error={ordersState.error}
                filter={selectedFilter}
                loading={
                  ordersState.status === "loading" ||
                  ordersState.status === "idle"
                }
                onCreateOrder={openCreateOrder}
                onFilterChange={setSelectedFilter}
                onOpenOrder={openOrderDetails}
                onRetry={ordersState.refresh}
                orders={visibleOrders}
                query={query}
                refreshing={ordersState.status === "refreshing"}
                setQuery={setQuery}
                sourceOrderCount={ordersState.orders.length}
              />
            </View>
            <View
              accessibilityElementsHidden={activeTabIndex !== 1}
              importantForAccessibility={
                activeTabIndex === 1 ? "auto" : "no-hide-descendants"
              }
              pointerEvents={activeTabIndex === 1 ? "auto" : "none"}
              style={[styles.page, { width: viewportWidth }]}
            >
              <AccountPlaceholder />
            </View>
          </Animated.ScrollView>
        </View>

        <View
          style={[
            styles.tabBarDock,
            { paddingBottom: Math.max(insets.bottom - 8, 12) },
          ]}
        >
          <MobileWorkspaceTabBar
            activeIndex={activeTabIndex}
            compact
            onChange={setTabIndex}
            onLayoutWidthChange={setTabBarWidth}
            progress={tabProgress}
            tabs={DISPATCHER_TABS}
            width={tabBarWidth}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

function OrdersPage({
  error,
  filter,
  loading,
  onCreateOrder,
  onFilterChange,
  onOpenOrder,
  onRetry,
  orders,
  query,
  refreshing,
  setQuery,
  sourceOrderCount,
}: {
  error: Error | null;
  filter: DispatcherStatusFilter;
  loading: boolean;
  onCreateOrder(): void;
  onFilterChange(filter: DispatcherStatusFilter): void;
  onOpenOrder(orderId: string): void;
  onRetry(): void;
  orders: OrderListItem[];
  query: string;
  refreshing: boolean;
  setQuery(query: string): void;
  sourceOrderCount: number;
}) {
  const filtered = query.trim().length > 0 || filter !== "all";

  const listHeader = (
    <View>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Замовлення</Text>
          <Text style={styles.subtitle}>Усі замовлення</Text>
        </View>
        <Pressable
          accessibilityLabel="Створити нове замовлення"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onCreateOrder}
          style={({ pressed }) => [
            styles.headerButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.addButtonText}>+</Text>
        </Pressable>
      </View>

      <View style={styles.searchField}>
        <SymbolView
          fallback={<Text style={styles.searchFallback}>⌕</Text>}
          name={{ android: "search", ios: "magnifyingglass", web: "search" }}
          size={19}
          tintColor={colors.textMuted}
        />
        <TextInputLike
          accessibilityLabel="Пошук замовлень"
          onChangeText={setQuery}
          placeholder="Пошук за номером, адресою або клієнтом"
          value={query}
        />
      </View>

      <ScrollView
        contentContainerStyle={styles.filtersContent}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {FILTERS.map((item) => {
          const active = item.key === filter;
          return (
            <Pressable
              accessibilityLabel={`Фільтр ${item.label}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              key={item.key}
              onPress={() => onFilterChange(item.key)}
              style={({ pressed }) => [
                styles.filterChip,
                active && styles.filterChipActive,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.filterDot,
                  { backgroundColor: active ? colors.onPrimary : item.dot },
                ]}
              />
              <Text
                style={[styles.filterText, active && styles.filterTextActive]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.stateCard}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Завантажуємо замовлення…</Text>
        </View>
      ) : error ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>
            Не вдалося завантажити замовлення
          </Text>
          <Text style={styles.stateText}>
            Перевірте підключення та повторіть спробу.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={styles.retryButton}
          >
            <Text style={styles.retryText}>Спробувати ще раз</Text>
          </Pressable>
        </View>
      ) : null}

      {!loading && !error && orders.length === 0 ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>
            {filtered ? "Нічого не знайдено" : "Замовлень поки немає"}
          </Text>
          <Text style={styles.stateText}>
            {filtered
              ? "Змініть пошук або вибраний фільтр."
              : "Створіть перше замовлення за допомогою кнопки «+»."}
          </Text>
        </View>
      ) : null}

      {!loading && !error && sourceOrderCount > 0 && orders.length > 0 ? (
        <Text style={styles.resultHint}>
          {orders.length} замовлень у списку
        </Text>
      ) : null}
    </View>
  );

  return (
    <FlatList
      contentContainerStyle={styles.ordersContent}
      data={loading || error ? [] : orders}
      keyExtractor={(item) => item.id}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={listHeader}
      refreshControl={
        <RefreshControl
          onRefresh={() => void onRetry()}
          refreshing={refreshing}
          tintColor={colors.primary}
        />
      }
      renderItem={({ item }) => (
        <OrderCard onPress={onOpenOrder} order={item} />
      )}
      showsVerticalScrollIndicator={false}
      style={styles.ordersList}
    />
  );
}

function TextInputLike({
  accessibilityLabel,
  onChangeText,
  placeholder,
  value,
}: {
  accessibilityLabel: string;
  onChangeText(value: string): void;
  placeholder: string;
  value: string;
}) {
  return (
    <TextInput
      accessibilityLabel={accessibilityLabel}
      autoCorrect={false}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.textMuted}
      returnKeyType="search"
      style={styles.searchInput}
      value={value}
    />
  );
}

function OrderCard({
  onPress,
  order,
}: {
  onPress(orderId: string): void;
  order: OrderListItem;
}) {
  const overdue = isOrderOverdue(order);
  const accessibilityLabel = [
    `Замовлення ${order.orderNumber}`,
    priorityLabels[order.priority],
    statusLabels[order.status],
    `${formatDate(order.scheduledAt)} ${formatTime(order.scheduledAt)}`,
    `з ${order.pickupAddress}`,
    `до ${order.destinationAddress}`,
  ].join(", ");

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={() => onPress(order.id)}
      style={({ pressed }) => [styles.orderCard, pressed && styles.cardPressed]}
    >
      <View
        style={[
          styles.orderIcon,
          order.priority === "urgent"
            ? styles.orderIconUrgent
            : styles.orderIconPlanned,
        ]}
      >
        <SymbolView
          fallback={
            <Text style={styles.orderIconFallback}>
              {order.status === "completed"
                ? "✓"
                : order.status === "cancelled"
                  ? "×"
                  : "◷"}
            </Text>
          }
          name={
            order.status === "completed"
              ? "checkmark.circle"
              : order.status === "cancelled"
                ? "xmark.circle"
                : order.priority === "urgent"
                  ? "clock"
                  : "calendar"
          }
          size={20}
          tintColor={
            order.priority === "urgent" ? colors.danger : colors.primary
          }
        />
      </View>

      <View style={styles.orderMain}>
        <View style={styles.orderTopLine}>
          <Text style={styles.orderNumber}>{order.orderNumber}</Text>
          <View style={styles.dateBlock}>
            <Text style={styles.orderDate}>
              {formatDate(order.scheduledAt)}
            </Text>
            <Text style={[styles.orderTime, overdue && styles.overdueText]}>
              {formatTime(order.scheduledAt)}
              {overdue ? " · Прострочено" : ""}
            </Text>
          </View>
        </View>

        <View style={styles.badgesRow}>
          <Badge
            label={priorityLabels[order.priority]}
            tone={order.priority === "urgent" ? "danger" : "info"}
          />
          <Badge
            label={classLabels[order.serviceClass]}
            tone={order.serviceClass === "vip" ? "vip" : "standard"}
          />
          <Badge
            label={statusLabels[order.status]}
            tone={statusTone(order.status)}
          />
        </View>

        <View style={styles.addressRow}>
          <View style={[styles.addressDot, styles.pickupDot]} />
          <Text numberOfLines={2} style={styles.addressText}>
            {order.pickupAddress}
          </Text>
        </View>
        <View style={styles.addressRow}>
          <View style={[styles.addressDot, styles.destinationDot]} />
          <Text numberOfLines={2} style={styles.addressText}>
            {order.destinationAddress}
          </Text>
        </View>

        <View style={styles.operationRow}>
          <SymbolView
            fallback={<Text style={styles.operationFallback}>▣</Text>}
            name={{ android: "assignment", ios: "doc.text", web: "assignment" }}
            size={14}
            tintColor={colors.textMuted}
          />
          <Text numberOfLines={1} style={styles.operationText}>
            {operationLabels[order.operationType]}
          </Text>
        </View>
      </View>

      <View style={styles.chevron}>
        <SymbolView
          fallback={<Text style={styles.chevronFallback}>›</Text>}
          name={{
            android: "chevron_right",
            ios: "chevron.right",
            web: "chevron_right",
          }}
          size={20}
          tintColor={colors.textMuted}
        />
      </View>
    </Pressable>
  );
}

function Badge({ label, tone }: { label: string; tone: BadgeTone }) {
  return (
    <View style={[styles.badge, badgeStyles[tone].background]}>
      <Text style={[styles.badgeText, badgeStyles[tone].text]}>{label}</Text>
    </View>
  );
}

type BadgeTone = "danger" | "info" | "vip" | "standard" | "success" | "neutral";

const badgeStyles: Record<BadgeTone, { background: object; text: object }> = {
  danger: {
    background: { backgroundColor: colors.dangerSoft },
    text: { color: colors.dangerStrong },
  },
  info: {
    background: { backgroundColor: colors.infoSoft },
    text: { color: colors.info },
  },
  neutral: {
    background: { backgroundColor: colors.surfaceMuted },
    text: { color: colors.textSecondary },
  },
  standard: {
    background: { backgroundColor: colors.primarySofter },
    text: { color: colors.primaryText },
  },
  success: {
    background: { backgroundColor: colors.successSoft },
    text: { color: colors.successStrong },
  },
  vip: {
    background: { backgroundColor: colors.vipSoft },
    text: { color: colors.vipText },
  },
};

const statusTone = (status: OrderStatus): BadgeTone => {
  if (status === "in_progress") return "success";
  if (status === "cancelled") return "neutral";
  if (status === "completed") return "vip";
  if (status === "assigned") return "info";
  return "neutral";
};

function AccountPlaceholder() {
  return (
    <View style={styles.accountPlaceholder}>
      <View style={styles.accountIcon}>
        <SymbolView
          fallback={<Text style={styles.accountIconFallback}>●</Text>}
          name={{ android: "person", ios: "person.crop.circle", web: "person" }}
          size={28}
          tintColor={colors.primary}
        />
      </View>
      <Text style={styles.accountTitle}>Акаунт</Text>
      <Text style={styles.accountText}>
        Розділ акаунта буде реалізовано наступним етапом.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  workspace: { flex: 1 },
  pagesViewport: { flex: 1, overflow: "hidden" },
  pager: { flex: 1 },
  page: { height: "100%" },
  ordersList: { flex: 1 },
  ordersContent: { paddingHorizontal: 14, paddingBottom: 16 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerCopy: { flex: 1 },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.35,
  },
  subtitle: {
    marginTop: 2,
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  headerButton: {
    width: 43,
    height: 43,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  addButtonText: {
    color: colors.primary,
    fontSize: 27,
    fontWeight: "500",
    lineHeight: 29,
  },
  searchField: {
    minHeight: 43,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
  },
  searchFallback: { color: colors.textMuted, fontSize: 21 },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 12,
    paddingVertical: 9,
  },
  filtersContent: { gap: 6, paddingVertical: 10 },
  filterChip: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 17,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    ...shadows.card,
  },
  filterChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  filterDot: { width: 7, height: 7, borderRadius: 99 },
  filterText: { color: colors.textSecondary, fontSize: 9, fontWeight: "800" },
  filterTextActive: { color: colors.onPrimary },
  resultHint: {
    marginBottom: 10,
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  stateCard: {
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    gap: 8,
    marginTop: 6,
    padding: 18,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
  stateText: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },
  retryButton: {
    marginTop: 2,
    borderRadius: 11,
    backgroundColor: colors.primary,
    paddingHorizontal: 15,
    paddingVertical: 9,
  },
  retryText: { color: colors.onPrimary, fontSize: 12, fontWeight: "800" },
  orderCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 17,
    backgroundColor: colors.surface,
    marginBottom: 8,
    padding: 10,
    ...shadows.card,
  },
  cardPressed: { opacity: 0.8 },
  orderIcon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
  },
  orderIconUrgent: { backgroundColor: colors.dangerSoft },
  orderIconPlanned: { backgroundColor: colors.primarySoft },
  orderIconFallback: { color: colors.primary, fontSize: 18, fontWeight: "800" },
  orderMain: { flex: 1, gap: 4 },
  orderTopLine: { minHeight: 20, position: "relative" },
  orderNumber: {
    paddingRight: 78,
    color: colors.text,
    fontSize: 15,
    fontWeight: "800",
    lineHeight: 19,
  },
  dateBlock: {
    position: "absolute",
    top: 0,
    right: -7,
    alignItems: "flex-end",
  },
  orderDate: { color: colors.textSecondary, fontSize: 11, fontWeight: "700" },
  orderTime: {
    marginTop: 1,
    color: colors.primary,
    fontSize: 13,
    fontWeight: "800",
  },
  overdueText: { color: colors.danger },
  badgesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    marginRight: 35,
    marginBottom: 8,
  },
  badge: { borderRadius: 8, paddingHorizontal: 5, paddingVertical: 4 },
  badgeText: { fontSize: 11, fontWeight: "800" },
  addressRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  addressDot: { width: 7, height: 7, borderRadius: 99, marginTop: 4 },
  pickupDot: { backgroundColor: colors.successDot },
  destinationDot: { backgroundColor: colors.routeDestination },
  addressText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  operationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 0,
  },
  operationFallback: { color: colors.textMuted, fontSize: 13 },
  operationText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  chevron: { marginTop: 3 },
  chevronFallback: { color: colors.textMuted, fontSize: 24, lineHeight: 27 },
  tabBarDock: {
    backgroundColor: "transparent",
    paddingHorizontal: 24,
    paddingTop: 7,
  },
  pressed: { opacity: 0.75 },
  accountPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 26,
  },
  accountIcon: {
    width: 72,
    height: 72,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
  },
  accountIconFallback: { color: colors.primary, fontSize: 30 },
  accountTitle: {
    marginTop: 18,
    color: colors.text,
    fontSize: 24,
    fontWeight: "800",
  },
  accountText: {
    maxWidth: 280,
    marginTop: 8,
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
  },
});
