import { FilterScrollView } from '@/components/ui/FilterScrollView';
import { SymbolView } from "expo-symbols";
// Like AdminScreen's create forms, load this module with the workspace rather
// than on the first '+' navigation. Importing code does not mount a draft.
import "./DispatcherOrderEditScreen";
import { getFilterScrollOffset } from "@/components/ui/filterScroll";
import { router, useFocusEffect } from "expo-router";
import type { AuthSessionUser } from "@project-fleet/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  SectionList,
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
import { WorkspaceAccountPage } from "@/components/WorkspaceAccountPage";
import {
  APP_PAGE_TRANSITION_DURATION_MS,
  APP_PAGE_TRANSITION_EASING,
} from "@/constants/motion";
import { colors, shadows } from "@/constants/theme";
import { ConfirmModal } from "@/features/driver/components/ConfirmModal";
import type { OrderListItem } from "@/services/orders/ordersModel";
import { useAppServices } from "@/state/AppServicesProvider";
import { useAuth } from "@/state/AuthProvider";
import { useOrderArchive } from "@/state/OrdersProvider";

import {
  filterAndSortOrders,
  isOrderOverdue,
  type DispatcherStatusFilter,
} from "./dispatcherOrdersModel";
import { useDispatcherOrders } from "./useDispatcherOrders";
import {
  classLabels,
  dispatcherBadgeColors,
  formatDate,
  formatTime,
  getDispatcherAssignmentContext,
  getDispatcherStatusLabel,
  getDispatcherStatusTone,
  operationLabels,
  priorityLabels,
  type DispatcherBadgeTone,
} from "./orderPresentation";
import {
  getAttentionAccessibilityText,
  getAttentionPresentation,
  getSynchronizedActiveAttentionReasons,
} from "../logist/logistAttentionModel";
import { getLogistQueueAttentionReason as getQueueAttentionReason } from "../logist/logistQueueModel";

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

interface DispatcherOrderSection {
  data: OrderListItem[];
  filter?: Extract<DispatcherStatusFilter, "cancelled" | "completed">;
  key: string;
  title?: string;
  totalCount: number;
}

export function DispatcherScreen() {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const { ordersService, realtime } = useAppServices();
  const {
    clearError: clearAuthError,
    currentUser,
    error: authError,
    isBusy: isAuthBusy,
    signOut,
  } = useAuth();
  const ordersState = useDispatcherOrders(ordersService);
  const reloadOrders = ordersState.reloadSilently;
  const hasReceivedInitialFocus = useRef(false);
  const isRefreshingAfterReturn = useRef(false);
  const pagerRef = useAnimatedRef<Animated.ScrollView>();
  const activeTabIndexRef = useRef(0);
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [isPagerTransitioning, setIsPagerTransitioning] = useState(false);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const [query, setQuery] = useState("");
  const [selectedFilter, setSelectedFilter] =
    useState<DispatcherStatusFilter>("all");
  const [showSignOutConfirmation, setShowSignOutConfirmation] = useState(false);
  const tabProgress = useSharedValue(0);
  const tabTransitioning = useSharedValue(false);
  const pagerTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useFocusEffect(
    useCallback(() => {
      if (hasReceivedInitialFocus.current) {
        // The shared realtime store already owns changes while the user visits
        // a detail screen. Keep manual/offline refresh and reconnect resync.
        if (realtime?.getStatus() === 'connected') return;
        if (isRefreshingAfterReturn.current) {
          return;
        }
        isRefreshingAfterReturn.current = true;
        void reloadOrders().finally(() => {
          isRefreshingAfterReturn.current = false;
        });
        return;
      }
      hasReceivedInitialFocus.current = true;
    }, [reloadOrders, realtime]),
  );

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
      tabProgress.value = withTiming(boundedIndex, {
        duration: APP_PAGE_TRANSITION_DURATION_MS,
        easing: APP_PAGE_TRANSITION_EASING,
        reduceMotion: ReduceMotion.System,
      });
      if (pagerTransitionTimerRef.current) {
        clearTimeout(pagerTransitionTimerRef.current);
      }
      // Keep the UI runtime one-way. A completion callback that crosses back
      // into JS can crash react-native-worklets on iOS/Hermes.
      pagerTransitionTimerRef.current = setTimeout(() => {
        pagerTransitionTimerRef.current = null;
        tabTransitioning.value = false;
        setTabTransitioning(false);
      }, APP_PAGE_TRANSITION_DURATION_MS + 32);
    },
    [setTabTransitioning, tabProgress, tabTransitioning, viewportWidth],
  );

  useEffect(
    () => () => {
      if (pagerTransitionTimerRef.current) {
        clearTimeout(pagerTransitionTimerRef.current);
      }
    },
    [],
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
    router.push("/(app)/dispatcher/orders/create");
  }, []);

  const openOrderDetails = useCallback((orderId: string) => {
    router.push(`/(app)/dispatcher/orders/${orderId}`);
  }, []);

  const openSignOutConfirmation = useCallback(() => {
    clearAuthError();
    setShowSignOutConfirmation(true);
  }, [clearAuthError]);

  const closeSignOutConfirmation = useCallback(() => {
    if (!isAuthBusy) {
      clearAuthError();
      setShowSignOutConfirmation(false);
    }
  }, [clearAuthError, isAuthBusy]);

  const confirmSignOut = useCallback(async () => {
    clearAuthError();
    if (await signOut({ activeShiftHandling: "none" })) {
      setShowSignOutConfirmation(false);
      router.replace("/");
    }
  }, [clearAuthError, signOut]);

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
              <DispatcherAccountPage
                errorMessage={authError?.message ?? null}
                loading={isAuthBusy}
                onSignOut={openSignOutConfirmation}
                user={currentUser}
              />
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
      <ConfirmModal
        confirmLabel="Вийти"
        destructive
        description="Для продовження роботи потрібно буде увійти знову."
        errorMessage={authError?.message ?? null}
        loading={isAuthBusy}
        onCancel={closeSignOutConfirmation}
        onConfirm={() => void confirmSignOut()}
        title="Вийти з акаунта?"
        visible={showSignOutConfirmation}
      />
    </SafeAreaView>
  );
}

/**
 * Read-only reuse of the dispatcher order list for roles that may monitor
 * orders but must not create or change them.
 */
export function DispatcherOrdersList({
  contentHorizontalPadding = 14,
  onOpenOrder,
  onOpenAccount,
}: {
  contentHorizontalPadding?: number;
  onOpenOrder?: (orderId: string) => void;
  onOpenAccount?: () => void;
}) {
  const { ordersService } = useAppServices();
  const ordersState = useDispatcherOrders(ordersService);
  const [query, setQuery] = useState("");
  const [selectedFilter, setSelectedFilter] =
    useState<DispatcherStatusFilter>("all");
  const visibleOrders = useMemo(
    () => filterAndSortOrders(ordersState.orders, selectedFilter, query),
    [ordersState.orders, query, selectedFilter],
  );

  return (
    <OrdersPage
      error={ordersState.error}
      contentHorizontalPadding={contentHorizontalPadding}
      filter={selectedFilter}
      loading={
        ordersState.status === "loading" || ordersState.status === "idle"
      }
      onFilterChange={setSelectedFilter}
      onOpenOrder={onOpenOrder}
      onOpenAccount={onOpenAccount}
      onRetry={ordersState.refresh}
      orders={visibleOrders}
      query={query}
      setQuery={setQuery}
      sourceOrderCount={ordersState.orders.length}
    />
  );
}

function OrdersPage({
  contentHorizontalPadding = 14,
  error,
  filter,
  loading,
  onCreateOrder,
  onFilterChange,
  onOpenOrder,
  onOpenAccount,
  onRetry,
  orders,
  query,
  setQuery,
  sourceOrderCount,
}: {
  contentHorizontalPadding?: number;
  error: Error | null;
  filter: DispatcherStatusFilter;
  loading: boolean;
  onCreateOrder?: () => void;
  onFilterChange(filter: DispatcherStatusFilter): void;
  onOpenOrder?: (orderId: string) => void;
  onOpenAccount?: () => void;
  onRetry(): void | Promise<void>;
  orders: OrderListItem[];
  query: string;
  setQuery(query: string): void;
  sourceOrderCount: number;
}) {
  const filtered = query.trim().length > 0 || filter !== "all";
  const canCreateOrder = Boolean(onCreateOrder);
  const canOpenAccount = Boolean(onOpenAccount);
  const filtersScrollRef = useRef<ScrollView>(null);
  const filterLayouts = useRef<Partial<Record<DispatcherStatusFilter, number>>>({});
  const filterScrollMetrics = useRef({ contentWidth: 0, viewportWidth: 0, offset: 0 });
  const [archiveQuery, setArchiveQuery] = useState(query);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArchiveQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const completedArchive = useOrderArchive(
    "completed",
    archiveQuery,
    filter === "completed" ? 50 : 10,
  );
  const cancelledArchive = useOrderArchive(
    "cancelled",
    archiveQuery,
    filter === "cancelled" ? 50 : 10,
  );
  const selectedArchive = filter === "completed"
    ? completedArchive
    : filter === "cancelled"
      ? cancelledArchive
      : null;
  const sections = useMemo<DispatcherOrderSection[]>(() => {
    if (filter === "completed") {
      return [{
        data: [...completedArchive.items],
        key: "completed",
        totalCount: completedArchive.totalCount,
      }];
    }
    if (filter === "cancelled") {
      return [{
        data: [...cancelledArchive.items],
        key: "cancelled",
        totalCount: cancelledArchive.totalCount,
      }];
    }
    if (filter !== "all") {
      return [{ data: orders, key: filter, totalCount: orders.length }];
    }
    return [
      { data: orders, key: "operational", title: "Активні", totalCount: orders.length },
      {
        data: completedArchive.items.slice(0, 10),
        filter: "completed" as const,
        key: "completed-preview",
        title: "Завершені",
        totalCount: completedArchive.totalCount,
      },
      {
        data: cancelledArchive.items.slice(0, 10),
        filter: "cancelled" as const,
        key: "cancelled-preview",
        title: "Скасовані",
        totalCount: cancelledArchive.totalCount,
      },
    ].filter((section) => section.data.length > 0);
  }, [
    cancelledArchive.items,
    cancelledArchive.totalCount,
    completedArchive.items,
    completedArchive.totalCount,
    filter,
    orders,
  ]);
  const archiveInitialLoading = Boolean(
    selectedArchive
    && selectedArchive.items.length === 0
    && (selectedArchive.status === "idle" || selectedArchive.status === "loading"),
  );
  const archiveInitialError = Boolean(
    selectedArchive
    && selectedArchive.items.length === 0
    && selectedArchive.status === "error",
  );
  const displayedCount = sections.reduce((total, section) => total + section.data.length, 0);
  const showEmpty = !loading
    && !error
    && !archiveInitialError
    && !archiveInitialLoading
    && displayedCount === 0;

  const changeFilter = (nextFilter: DispatcherStatusFilter) => {
    onFilterChange(nextFilter);
    const chipX = filterLayouts.current[nextFilter];
    if (chipX === undefined) return;
    const { contentWidth, viewportWidth, offset } = filterScrollMetrics.current;
    const target = getFilterScrollOffset(chipX, viewportWidth, contentWidth, offset);
    if (target !== null) {
      filtersScrollRef.current?.scrollTo({ animated: true, x: target, y: 0 });
    }
  };

  const refreshVisible = async () => {
    setPullRefreshing(true);
    try {
      const tasks: Promise<unknown>[] = [Promise.resolve(onRetry())];
      if (filter === "completed") tasks.push(completedArchive.refresh());
      else if (filter === "cancelled") tasks.push(cancelledArchive.refresh());
      else if (filter === "all") tasks.push(completedArchive.refresh(), cancelledArchive.refresh());
      await Promise.all(tasks);
    } finally {
      setPullRefreshing(false);
    }
  };

  const listHeader = (
    <View>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Замовлення</Text>
          <Text style={styles.subtitle}>Усі замовлення</Text>
        </View>
        {canCreateOrder || canOpenAccount ? (
          <View style={styles.headerActions}>
            {canCreateOrder ? (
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
            ) : null}
            {canOpenAccount ? (
              <Pressable
                accessibilityLabel="Відкрити акаунт адміністратора"
                accessibilityRole="button"
                hitSlop={6}
                onPress={onOpenAccount}
                style={({ pressed }) => [
                  styles.settingsButton,
                  pressed && styles.pressed,
                ]}
              >
                <SymbolView
                  fallback={<Text style={styles.settingsFallback}>●</Text>}
                  name={{
                    ios: "person.crop.circle",
                    android: "account_circle",
                    web: "person",
                  }}
                  size={21}
                  tintColor={colors.primary}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}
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

      <FilterScrollView
        ref={filtersScrollRef}
        onLayout={(event) => {
          filterScrollMetrics.current.viewportWidth = event.nativeEvent.layout.width;
        }}
        onContentSizeChange={(width) => {
          filterScrollMetrics.current.contentWidth = width;
        }}
        onScroll={(event) => {
          filterScrollMetrics.current.offset = event.nativeEvent.contentOffset.x;
        }}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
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
              onLayout={(event) => {
                filterLayouts.current[item.key] = event.nativeEvent.layout.x;
              }}
              onPress={() => changeFilter(item.key)}
              style={({ pressed }) => [
                styles.filterChip,
                active && styles.filterChipActive,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[styles.filterText, active && styles.filterTextActive]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </FilterScrollView>

      {loading || archiveInitialLoading ? (
        <View style={styles.stateCard}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Завантажуємо замовлення…</Text>
        </View>
      ) : error || archiveInitialError ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>
            Не вдалося завантажити замовлення
          </Text>
          <Text style={styles.stateText}>
            Перевірте підключення та повторіть спробу.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void (selectedArchive ? selectedArchive.refresh() : onRetry())}
            style={styles.retryButton}
          >
            <Text style={styles.retryText}>Спробувати ще раз</Text>
          </Pressable>
        </View>
      ) : null}

      {showEmpty ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>
            {filtered ? "Нічого не знайдено" : "Замовлень поки немає"}
          </Text>
          <Text style={styles.stateText}>
            {filtered
              ? "Змініть пошук або вибраний фільтр."
              : canCreateOrder
                ? "Створіть перше замовлення за допомогою кнопки «+»."
                : "Замовлень поки немає."}
          </Text>
        </View>
      ) : null}

      {!loading && !error && displayedCount > 0 ? (
        <Text style={[
          styles.resultHint,
          filter !== "all" && styles.resultHintWithoutSection,
        ]}>
          {filter === "all"
            ? `${sourceOrderCount + completedArchive.totalCount + cancelledArchive.totalCount} замовлень загалом`
            : `${selectedArchive?.totalCount ?? displayedCount} замовлень у списку`}
        </Text>
      ) : null}
    </View>
  );

  return (
    <SectionList
      contentContainerStyle={[
        styles.ordersContent,
        { paddingHorizontal: contentHorizontalPadding },
      ]}
      initialNumToRender={10}
      keyExtractor={(item) => item.id}
      keyboardShouldPersistTaps="handled"
      ListFooterComponent={selectedArchive?.status === "loading_more" ? (
        <ActivityIndicator color={colors.primary} style={styles.archiveFooter} />
      ) : selectedArchive?.error && selectedArchive.items.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void (selectedArchive.hasMore
            ? selectedArchive.loadMore()
            : selectedArchive.refresh())}
        >
          <Text style={styles.archiveError}>Не вдалося оновити архів. Натисніть, щоб повторити.</Text>
        </Pressable>
      ) : null}
      ListHeaderComponent={listHeader}
      maxToRenderPerBatch={10}
      onEndReached={() => {
        if (selectedArchive?.hasMore) void selectedArchive.loadMore();
      }}
      onEndReachedThreshold={0.4}
      refreshControl={
        <RefreshControl
          onRefresh={() => void refreshVisible()}
          // Background revalidation must not pull the whole list down on iOS.
          refreshing={pullRefreshing}
          tintColor={colors.primary}
        />
      }
      renderItem={({ item }) => (
        <OrderCard onPress={onOpenOrder} order={item} />
      )}
      renderSectionHeader={({ section }) => section.title ? (
        <View style={styles.orderSectionHeader}>
          <Text style={styles.orderSectionTitle}>
            {section.title} ({section.totalCount})
          </Text>
          {filter === "all" && section.filter && section.totalCount > 0 ? (
            <Pressable accessibilityRole="button" onPress={() => changeFilter(section.filter!)}>
              <Text style={styles.orderSectionAction}>Переглянути всі</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      sections={loading || error ? [] : sections}
      showsVerticalScrollIndicator={false}
      stickySectionHeadersEnabled={false}
      style={styles.ordersList}
      windowSize={7}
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
  onPress?: (orderId: string) => void;
  order: OrderListItem;
}) {
  const overdue = isOrderOverdue(order);
  const attentionReason = getQueueAttentionReason(order);
  const attentionPresentation = attentionReason
    ? getAttentionPresentation(attentionReason)
    : null;
  const attentionAccessibility = getAttentionAccessibilityText(
    getSynchronizedActiveAttentionReasons(order),
  );
  const accessibilityLabel = [
    `Замовлення ${order.orderNumber}`,
    attentionAccessibility || attentionPresentation?.description,
    priorityLabels[order.priority],
    getDispatcherStatusLabel(order),
    `${formatDate(order.scheduledAt)} ${formatTime(order.scheduledAt)}`,
    `з ${order.pickupAddress}`,
    `до ${order.destinationAddress}`,
  ]
    .filter(Boolean)
    .join(", ");

  const content = (
    <>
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
          <View style={styles.orderIdentity}>
            <Text numberOfLines={1} style={styles.orderNumber}>
              {order.orderNumber}
            </Text>
            <View style={styles.badgesRow}>
              {attentionPresentation ? (
                <Badge
                  label={attentionPresentation.shortLabel}
                  tone="attention"
                />
              ) : null}
              <Badge
                label={priorityLabels[order.priority]}
                tone={order.priority === "urgent" ? "danger" : "info"}
              />
              <Badge
                label={classLabels[order.serviceClass]}
                tone={order.serviceClass === "vip" ? "vip" : "standard"}
              />
              <Badge
                label={getDispatcherStatusLabel(order)}
                tone={getDispatcherStatusTone(order.status)}
              />
            </View>
          </View>
          <View style={styles.dateBlock}>
            <Text numberOfLines={1} style={styles.orderDate}>
              {formatDate(order.scheduledAt)}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.orderTime, overdue && styles.overdueText]}
            >
              {formatTime(order.scheduledAt)}
            </Text>
            {overdue ? (
              <Text style={styles.overdueLabel}>Прострочено</Text>
            ) : null}
          </View>
        </View>

        {order.assignedVehicle ? (
          <View style={styles.assignmentContextRow}>
            <SymbolView
              fallback={<Text style={styles.operationFallback}>▣</Text>}
              name={{
                android: "directions_car",
                ios: "car",
                web: "directions_car",
              }}
              size={14}
              tintColor={colors.textMuted}
            />
            <Text numberOfLines={1} style={styles.assignmentContextText}>
              {getDispatcherAssignmentContext(order)}
            </Text>
          </View>
        ) : null}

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
    </>
  );

  if (!onPress) {
    return <View style={styles.orderCard}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={() => onPress(order.id)}
      style={({ pressed }) => [styles.orderCard, pressed && styles.cardPressed]}
    >
      {content}
    </Pressable>
  );
}

function Badge({ label, tone }: { label: string; tone: DispatcherBadgeTone }) {
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: dispatcherBadgeColors[tone].background },
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          { color: dispatcherBadgeColors[tone].foreground },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function DispatcherAccountPage({
  errorMessage,
  loading,
  onSignOut,
  user,
}: {
  errorMessage: string | null;
  loading: boolean;
  onSignOut(): void;
  user: AuthSessionUser | null;
}) {
  return (
    <WorkspaceAccountPage
      errorMessage={errorMessage}
      loading={loading}
      onSignOut={onSignOut}
      roleLabel="Диспетчер"
      sessionDescription="Завершити поточну сесію диспетчера."
      subtitle="Особиста інформація диспетчера"
      user={user}
    />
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
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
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
  settingsButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  settingsFallback: { color: colors.primary, fontSize: 18, fontWeight: "800" },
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
  filterText: { color: colors.textSecondary, fontSize: 10, fontWeight: "800" },
  filterTextActive: { color: colors.onPrimary },
  resultHint: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  resultHintWithoutSection: { marginBottom: 18 },
  orderSectionHeader: {
    marginTop: 18,
    marginBottom: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  orderSectionTitle: { color: colors.text, fontSize: 16, fontWeight: "800" },
  orderSectionAction: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  archiveFooter: { marginVertical: 14 },
  archiveError: {
    marginVertical: 14,
    color: colors.danger,
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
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
    marginBottom: 11,
    padding: 11,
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
  orderMain: { flex: 1, gap: 6, minWidth: 0 },
  orderTopLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  orderIdentity: { flex: 1, minWidth: 0 },
  orderNumber: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 15,
    fontWeight: "800",
    lineHeight: 19,
  },
  dateBlock: {
    flexShrink: 0,
    minWidth: 92,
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
  overdueLabel: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 1,
  },
  badgesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginRight: 0,
    marginBottom: 5,
    marginTop: 3.5,
  },
  assignmentContextRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 1,
  },
  assignmentContextText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "700",
  },
  badge: { borderRadius: 5, paddingHorizontal: 6, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: "800" },
  addressRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  addressDot: { width: 7, height: 7, borderRadius: 99, marginTop: 4 },
  pickupDot: { backgroundColor: colors.successDot },
  destinationDot: { backgroundColor: colors.routeDestination },
  addressText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  operationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 1,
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
});
