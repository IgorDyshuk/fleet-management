import { FilterScrollView } from '@/components/ui/FilterScrollView';
import { PROJECT_TIME_ZONE, type AuthSessionUser } from "@project-fleet/shared";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  SectionList,
  ScrollView,
  Pressable,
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
  useAnimatedStyle,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { ActionButton } from "@/components/ActionButton";
import { WorkspaceAccountPage } from "@/components/WorkspaceAccountPage";
import { AttentionFooter } from "@/components/ui/AttentionFooter";
import { AdminUserRow } from "@/features/admin/AdminUserList";
import {
  MobileWorkspaceTabBar,
  type MobileWorkspaceTab,
} from "@/components/navigation/MobileWorkspaceTabBar";
import {
  APP_PAGE_TRANSITION_DURATION_MS,
  APP_PAGE_TRANSITION_EASING,
} from "@/constants/motion";
import { colors, shadows } from "@/constants/theme";
import { ConfirmModal } from "@/features/driver/components/ConfirmModal";
import { useAuth } from "@/state/AuthProvider";
import { useOrderArchive, useOrders } from "@/state/OrdersProvider";
import type { OrderListItem } from "@/services/orders/ordersModel";
import { getAttentionPresentation } from "./logistAttentionModel";
import {
  getLogistDriverSections,
  type LogistDriverResourceItem,
  type LogistDriverSectionKey,
} from "./logistDriversModel";
import {
  getLogistResourceSections,
  type LogistVehicleResourceItem,
  type LogistResourceSectionKey,
} from "./logistResourcesModel";
import { LogistVehicleResourceCard } from "./LogistVehicleResourceCard";
import {
  formatUrgentWaitingCountdown,
  getUrgentWaitingSeconds,
} from "./logistUrgentWaitingModel";
import { matchesLogistOrderQuery } from "./logistQueueModel";
import { useLogistResources } from "./useLogistResources";
import { useLogistDrivers } from "./useLogistDrivers";

import { LogistQueuePage } from "./LogistQueuePage";
import { getWorkFilterScrollOffset } from "./logistFilterScroll";
import {
  getLogistWorkStage,
  getWorkAttentionReason,
  isAssignedWorkOrder,
  isPendingUrgentWorkOrder,
  logistWorkFilterLabels,
  logistWorkFilterOrder,
  type LogistWorkFilter,
  workOperationLabels,
} from "./logistWorkModel";

const LOGIST_TABS = [
  {
    accessibilityLabel: "Відкрити чергу",
    fallback: "≡",
    icon: { android: "format_list_bulleted", ios: "tray.full", web: "list" },
    key: "queue",
    label: "Черга",
  },
  {
    accessibilityLabel: "Відкрити замовлення у роботі",
    fallback: "✓",
    icon: { android: "assignment", ios: "checklist", web: "assignment" },
    key: "work",
    label: "У роботі",
  },
  {
    accessibilityLabel: "Відкрити ресурси",
    fallback: "▣",
    icon: { android: "directions_car", ios: "car", web: "directions_car" },
    key: "resources",
    label: "Ресурси",
  },
  {
    accessibilityLabel: "Відкрити акаунт",
    fallback: "●",
    icon: { android: "person", ios: "person.crop.circle", web: "person" },
    key: "account",
    label: "Акаунт",
  },
] as const satisfies readonly MobileWorkspaceTab[];

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString("uk-UA", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: PROJECT_TIME_ZONE,
  });

const formatSyncTime = (value: string) =>
  new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: PROJECT_TIME_ZONE,
  }).format(new Date(value));

const getWorkCardIcon = (
  order: Pick<OrderListItem, "assignment" | "status" | "tripStage">,
) => {
  if (order.status === "completed") {
    return {
      android: "task_alt",
      ios: "checkmark.circle.fill",
      web: "task_alt",
    } as const;
  }
  if (order.status === "cancelled") {
    return {
      android: "cancel",
      ios: "xmark.circle.fill",
      web: "cancel",
    } as const;
  }
  if (order.assignment?.status === "scheduled") {
    return {
      android: "description",
      ios: "doc.text",
      web: "description",
    } as const;
  }
  if (order.status === "assigned") {
    return {
      android: "verified",
      ios: "checkmark.seal.fill",
      web: "verified",
    } as const;
  }
  if (order.tripStage === "arrived_pickup") {
    return {
      android: "location_on",
      ios: "mappin.circle.fill",
      web: "location_on",
    } as const;
  }
  if (order.tripStage === "departed_to_destination") {
    return {
      android: "near_me",
      ios: "location.north.circle.fill",
      web: "near_me",
    } as const;
  }
  return {
    android: "directions_car",
    ios: "car.fill",
    web: "directions_car",
  } as const;
};

const getWorkStatusBadgeLabel = (stage: string) => {
  if (stage === "Підтверджено водієм") return "Підтверджено\nводієм";
  if (stage === "Водій на місці подачі") return "Водій на місці\nподачі";
  if (stage === "В дорозі до призначення") return "В дорозі до\nпризначення";
  return stage;
};

export default function LogistScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string | string[] }>();
  const requestedTab = Array.isArray(tab) ? tab[0] : tab;
  const requestedTabIndex = Math.max(
    LOGIST_TABS.findIndex((item) => item.key === requestedTab),
    0,
  );
  const initialTabIndex = requestedTabIndex;
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const {
    clearError,
    currentUser,
    error: authError,
    isBusy,
    signOut,
  } = useAuth();
  const pagerRef = useAnimatedRef<Animated.ScrollView>();
  const activeTabIndexRef = useRef(initialTabIndex);
  const [activeTabIndex, setActiveTabIndex] = useState(initialTabIndex);
  const [mountedTabIndexes, setMountedTabIndexes] = useState<ReadonlySet<number>>(
    () => new Set([initialTabIndex]),
  );
  const [isPagerTransitioning, setIsPagerTransitioning] = useState(false);
  const [showSignOutConfirmation, setShowSignOutConfirmation] = useState(false);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const pagerTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const tabProgress = useSharedValue(0);
  const tabTransitioning = useSharedValue(false);

  const openSignOutConfirmation = useCallback(() => {
    clearError();
    setShowSignOutConfirmation(true);
  }, [clearError]);

  const closeSignOutConfirmation = useCallback(() => {
    if (!isBusy) {
      clearError();
      setShowSignOutConfirmation(false);
    }
  }, [clearError, isBusy]);

  const confirmSignOut = useCallback(async () => {
    clearError();
    if (await signOut({ activeShiftHandling: "none" })) {
      setShowSignOutConfirmation(false);
      router.replace("/");
    }
  }, [clearError, signOut]);

  const setPagerTransitioning = useCallback((next: boolean) => {
    setIsPagerTransitioning((current) => (current === next ? current : next));
  }, []);

  useEffect(() => () => {
    if (pagerTransitionTimerRef.current) {
      clearTimeout(pagerTransitionTimerRef.current);
    }
  }, []);

  const updateTabBarWidth = useCallback((nextWidth: number) => {
    setTabBarWidth((current) =>
      Math.abs(current - nextWidth) < 0.5 ? current : nextWidth,
    );
  }, []);

  const ensureTabMounted = useCallback((index: number) => {
    setMountedTabIndexes((current) => {
      if (current.has(index)) return current;
      return new Set(current).add(index);
    });
  }, []);

  const changeTab = useCallback(
    (index: number) => {
      const boundedIndex = Math.max(0, Math.min(index, LOGIST_TABS.length - 1));
      if (viewportWidth <= 0 || boundedIndex === activeTabIndexRef.current) {
        return;
      }

      activeTabIndexRef.current = boundedIndex;
      ensureTabMounted(boundedIndex);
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
      );
      if (pagerTransitionTimerRef.current) {
        clearTimeout(pagerTransitionTimerRef.current);
      }
      // Keep the UI runtime one-way. Calling runOnJS from the Reanimated
      // completion callback can abort react-native-worklets on iOS/Hermes.
      pagerTransitionTimerRef.current = setTimeout(() => {
        pagerTransitionTimerRef.current = null;
        tabTransitioning.value = false;
        setPagerTransitioning(false);
      }, APP_PAGE_TRANSITION_DURATION_MS + 32);
    },
    [ensureTabMounted, setPagerTransitioning, tabProgress, tabTransitioning, viewportWidth],
  );

  useEffect(() => {
    changeTab(requestedTabIndex);
  }, [changeTab, requestedTabIndex]);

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
            LOGIST_TABS.length - 1,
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
          LOGIST_TABS.length - 1,
        ),
      );
      activeTabIndexRef.current = nextIndex;
      ensureTabMounted(nextIndex);
      setActiveTabIndex((current) =>
        current === nextIndex ? current : nextIndex,
      );
      // A diagonal swipe must never leave the horizontal pager vertically offset.
      pagerRef.current?.scrollTo({
        animated: false,
        x: nextIndex * viewportWidth,
        y: 0,
      });
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = nextIndex;
    },
    [ensureTabMounted, isPagerTransitioning, pagerRef, tabProgress, viewportWidth],
  );

  if (!currentUser || currentUser.role !== "logist") {
    return (
      <SafeAreaView edges={["top"]} style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Потрібен вхід логіста</Text>
          <Text style={styles.emptyText}>
            Увійдіть до облікового запису логіста.
          </Text>
          <ActionButton onPress={() => void confirmSignOut()}>
            На головну
          </ActionButton>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <View style={styles.workspace}>
        <View style={styles.pagesViewport}>
          <Animated.ScrollView
            automaticallyAdjustContentInsets={false}
            contentContainerStyle={[
              styles.pagerContent,
              { width: viewportWidth * LOGIST_TABS.length },
            ]}
            contentInsetAdjustmentBehavior="never"
            alwaysBounceVertical={false}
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
              {mountedTabIndexes.has(0) ? <LogistQueuePage /> : null}
            </View>
            <View
              accessibilityElementsHidden={activeTabIndex !== 1}
              importantForAccessibility={
                activeTabIndex === 1 ? "auto" : "no-hide-descendants"
              }
              pointerEvents={activeTabIndex === 1 ? "auto" : "none"}
              style={[styles.page, { width: viewportWidth }]}
            >
              {mountedTabIndexes.has(1) ? (
                <LogistWorkPage />
              ) : null}
            </View>
            <View
              accessibilityElementsHidden={activeTabIndex !== 2}
              importantForAccessibility={
                activeTabIndex === 2 ? "auto" : "no-hide-descendants"
              }
              pointerEvents={activeTabIndex === 2 ? "auto" : "none"}
              style={[styles.page, { width: viewportWidth }]}
            >
              {mountedTabIndexes.has(2) ? <LogistResourcesPage /> : null}
            </View>
            <View
              accessibilityElementsHidden={activeTabIndex !== 3}
              importantForAccessibility={
                activeTabIndex === 3 ? "auto" : "no-hide-descendants"
              }
              pointerEvents={activeTabIndex === 3 ? "auto" : "none"}
              style={[styles.page, { width: viewportWidth }]}
            >
              {mountedTabIndexes.has(3) ? (
                <LogistAccountPage
                  errorMessage={authError?.message ?? null}
                  isBusy={isBusy}
                  onSignOut={openSignOutConfirmation}
                  user={currentUser}
                />
              ) : null}
            </View>
          </Animated.ScrollView>
        </View>

        <View
          style={[
            styles.tabBarDock,
            { paddingBottom: Math.max(insets.bottom - 4, 8) },
          ]}
        >
          <MobileWorkspaceTabBar
            activeIndex={activeTabIndex}
            compact
            onChange={changeTab}
            onLayoutWidthChange={updateTabBarWidth}
            progress={tabProgress}
            tabs={LOGIST_TABS}
            width={tabBarWidth}
          />
        </View>
      </View>
      <ConfirmModal
        confirmLabel="Вийти"
        destructive
        description="Для продовження роботи потрібно буде увійти знову."
        errorMessage={authError?.message ?? null}
        loading={isBusy}
        onCancel={closeSignOutConfirmation}
        onConfirm={() => void confirmSignOut()}
        title="Вийти з акаунта?"
        visible={showSignOutConfirmation}
      />
    </SafeAreaView>
  );
}

function LogistWorkPage() {
  const {
    error,
    lastSuccessfulSyncAt,
    orderIds,
    ordersById,
    refresh,
    status,
  } = useOrders();
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullRefreshInFlightRef = useRef(false);
  const [query, setQuery] = useState("");
  const [archiveQuery, setArchiveQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<LogistWorkFilter>("all");
  const filtersScrollRef = useRef<ScrollView>(null);
  const filterLayouts = useRef<Partial<Record<LogistWorkFilter, number>>>({});
  const filterScrollMetrics = useRef({ contentWidth: 0, viewportWidth: 0, offset: 0 });

  useEffect(() => {
    const timer = setTimeout(() => setArchiveQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const completedArchive = useOrderArchive(
    "completed",
    archiveQuery,
    selectedFilter === "completed" ? 50 : 10,
  );
  const cancelledArchive = useOrderArchive(
    "cancelled",
    archiveQuery,
    selectedFilter === "cancelled" ? 50 : 10,
  );
  const operationalOrders = useMemo(
    () => orderIds.map((id) => ordersById[id]),
    [orderIds, ordersById],
  );
  const pending = useMemo(
    () => operationalOrders.filter(
      (order) => isPendingUrgentWorkOrder(order)
        && Boolean(order.assignment?.confirmationExpiresAt)
        && matchesLogistOrderQuery(order, query),
    ),
    [operationalOrders, query],
  );
  const activeOrders = useMemo(
    () => operationalOrders.filter(
      (order) => isAssignedWorkOrder(order) && matchesLogistOrderQuery(order, query),
    ),
    [operationalOrders, query],
  );
  const workFilterCounts = {
    active: pending.length + activeOrders.length,
    all: pending.length + activeOrders.length
      + completedArchive.totalCount + cancelledArchive.totalCount,
    cancelled: cancelledArchive.totalCount,
    completed: completedArchive.totalCount,
  };
  const sections = useMemo<WorkListSection[]>(() => {
    if (selectedFilter === "completed") {
      return [{
        data: completedArchive.items.map((order) => ({ kind: "terminal", order })),
        filter: "completed",
        key: "completed",
        title: logistWorkFilterLabels.completed,
        totalCount: completedArchive.totalCount,
      }];
    }
    if (selectedFilter === "cancelled") {
      return [{
        data: cancelledArchive.items.map((order) => ({ kind: "terminal", order })),
        filter: "cancelled",
        key: "cancelled",
        title: logistWorkFilterLabels.cancelled,
        totalCount: cancelledArchive.totalCount,
      }];
    }

    const next: WorkListSection[] = [
      {
        data: pending.map((order) => ({ kind: "pending", order })),
        key: "pending",
        title: "Очікує підтвердження",
        totalCount: pending.length,
      },
      {
        data: activeOrders.map((order) => ({ kind: "active", order })),
        key: "active",
        title: "Призначені та виконуються",
        totalCount: activeOrders.length,
      },
    ];
    if (selectedFilter === "all") {
      next.push(
        {
          data: completedArchive.items.slice(0, 10).map((order) => ({ kind: "terminal", order })),
          filter: "completed",
          key: "completed-preview",
          title: logistWorkFilterLabels.completed,
          totalCount: completedArchive.totalCount,
        },
        {
          data: cancelledArchive.items.slice(0, 10).map((order) => ({ kind: "terminal", order })),
          filter: "cancelled",
          key: "cancelled-preview",
          title: logistWorkFilterLabels.cancelled,
          totalCount: cancelledArchive.totalCount,
        },
      );
    }
    return next.filter((section) => section.data.length > 0);
  }, [
    activeOrders,
    cancelledArchive.items,
    cancelledArchive.totalCount,
    completedArchive.items,
    completedArchive.totalCount,
    pending,
    selectedFilter,
  ]);
  const isInitialLoading = lastSuccessfulSyncAt === null && status !== "error";
  const isInitialError = lastSuccessfulSyncAt === null && status === "error";
  const hasStaleData = lastSuccessfulSyncAt !== null && error !== null;
  const selectedArchive = selectedFilter === "completed"
    ? completedArchive
    : selectedFilter === "cancelled"
      ? cancelledArchive
      : null;
  const isArchiveInitialLoading = Boolean(
    selectedArchive
    && selectedArchive.items.length === 0
    && (selectedArchive.status === "idle" || selectedArchive.status === "loading"),
  );
  const isArchiveInitialError = Boolean(
    selectedArchive
    && selectedArchive.items.length === 0
    && selectedArchive.status === "error",
  );
  const showInitialLoading = isInitialLoading || isArchiveInitialLoading;
  const showInitialError = isInitialError || isArchiveInitialError;

  const selectFilter = (filter: LogistWorkFilter) => {
    setSelectedFilter(filter);
    const chipX = filterLayouts.current[filter];
    if (chipX === undefined) return;
    const { contentWidth, viewportWidth, offset } = filterScrollMetrics.current;
    const target = getWorkFilterScrollOffset(chipX, viewportWidth, contentWidth, offset);
    if (target !== null) {
      filtersScrollRef.current?.scrollTo({ animated: true, x: target, y: 0 });
    }
  };

  const refreshVisibleData = async () => {
    if (pullRefreshInFlightRef.current) return;
    pullRefreshInFlightRef.current = true;
    setPullRefreshing(true);
    try {
      const tasks: Promise<void>[] = [refresh()];
      if (selectedFilter === "completed") tasks.push(completedArchive.refresh());
      else if (selectedFilter === "cancelled") tasks.push(cancelledArchive.refresh());
      else if (selectedFilter === "all") {
        tasks.push(completedArchive.refresh(), cancelledArchive.refresh());
      }
      await Promise.all(tasks);
    } finally {
      pullRefreshInFlightRef.current = false;
      setPullRefreshing(false);
    }
  };

  return (
    <SectionList
      contentContainerStyle={styles.workContent}
      initialNumToRender={8}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(item) => `${item.kind}:${item.order.id}`}
      ListEmptyComponent={!showInitialLoading && !showInitialError ? (
        <Text style={styles.placeholderText}>
          {query.trim()
            ? "Нічого не знайдено. Спробуйте змінити пошуковий запит."
            : "Наразі немає замовлень у цьому розділі."}
        </Text>
      ) : null}
      ListFooterComponent={selectedArchive ? (
        <WorkArchiveFooter archive={selectedArchive} />
      ) : null}
      ListHeaderComponent={<View style={styles.workHeader}>
        <View>
          <Text style={styles.pageTitle}>У роботі</Text>
          <Text style={styles.pageSubtitle}>Поточні призначення та очікування водія</Text>
        </View>
        {isInitialLoading ? <WorkLoadingState /> : null}
        {isInitialError ? (
          <WorkErrorState
            onRetry={() => void refresh()}
          />
        ) : null}
        {!isInitialLoading && !isInitialError ? (
          <>
            {hasStaleData && lastSuccessfulSyncAt ? (
              <WorkStaleDataNotice
                lastSuccessfulSyncAt={lastSuccessfulSyncAt}
                onRetry={() => void refresh()}
              />
            ) : null}
            <View style={styles.searchField}>
              <SymbolView
                fallback={<Text style={styles.searchFallback}>⌕</Text>}
                name={{ android: "search", ios: "magnifyingglass", web: "search" }}
                size={17}
                tintColor={colors.textSecondary}
              />
              <TextInput
                accessibilityLabel="Пошук у роботі"
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="never"
                onChangeText={setQuery}
                placeholder="Номер, адреса або замовник"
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
                  onPress={() => setQuery("")}
                  style={({ pressed }) => [
                    styles.clearSearchButton,
                    pressed && styles.filterChipPressed,
                  ]}
                >
                  <SymbolView
                    fallback={<Text style={styles.clearSearchFallback}>×</Text>}
                    name={{ android: "cancel", ios: "xmark.circle.fill", web: "cancel" }}
                    size={17}
                    tintColor={colors.textSecondary}
                  />
                </Pressable>
              ) : null}
            </View>
            <FilterScrollView
              accessibilityLabel="Фільтри роботи"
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
              contentContainerStyle={styles.workFiltersContent}
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              style={styles.workFiltersScroll}
            >
              {logistWorkFilterOrder.map((filter) => {
                const selected = filter === selectedFilter;
                const count = workFilterCounts[filter];
                return (
                  <Pressable
                    accessibilityLabel={`Фільтр ${logistWorkFilterLabels[filter]}, ${count}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    key={filter}
                    onLayout={(event) => {
                      filterLayouts.current[filter] = event.nativeEvent.layout.x;
                    }}
                    onPress={() => selectFilter(filter)}
                    style={({ pressed }) => [
                      styles.workFilter,
                      selected && styles.workFilterSelected,
                      pressed && styles.filterChipPressed,
                    ]}
                  >
                    <Text numberOfLines={1} style={[
                      styles.workFilterText,
                      selected && styles.workFilterTextSelected,
                    ]}>
                      {logistWorkFilterLabels[filter]}
                    </Text>
                    <View style={[
                      styles.workFilterCount,
                      selected && styles.workFilterCountSelected,
                    ]}>
                      <Text style={[
                        styles.workFilterCountText,
                        selected && styles.workFilterCountTextSelected,
                      ]}>
                        {count}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </FilterScrollView>
          </>
        ) : null}
        {isArchiveInitialLoading ? <WorkLoadingState /> : null}
        {isArchiveInitialError && selectedArchive ? (
          <WorkErrorState onRetry={() => void selectedArchive.refresh()} />
        ) : null}
      </View>}
      maxToRenderPerBatch={8}
      onEndReached={() => {
        if (selectedArchive?.hasMore) void selectedArchive.loadMore();
      }}
      onEndReachedThreshold={0.4}
      refreshControl={(
        <RefreshControl
          colors={[colors.primary]}
          onRefresh={() => void refreshVisibleData()}
          // Background archive revalidation must not pull the list down on iOS.
          refreshing={pullRefreshing}
          tintColor={colors.primary}
        />
      )}
      renderItem={({ item }) => item.kind === "pending"
        ? <PendingWorkCard order={item.order} />
        : <WorkOrderCard order={item.order} terminal={item.kind === "terminal"} />}
      renderSectionHeader={({ section }) => (
        <View style={styles.workSectionHeader}>
          <Text style={styles.sectionTitle}>
            {section.title} ({section.totalCount})
          </Text>
          {selectedFilter === "all" && section.filter && section.totalCount > 0 ? (
            <Pressable accessibilityRole="button" onPress={() => selectFilter(section.filter!)}>
              <Text style={styles.workSectionAction}>Переглянути всі</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      sections={showInitialLoading || showInitialError ? [] : sections}
      showsVerticalScrollIndicator={false}
      stickySectionHeadersEnabled={false}
      windowSize={7}
    />
  );
}

interface WorkListItem {
  kind: "active" | "pending" | "terminal";
  order: OrderListItem;
}

interface WorkListSection {
  data: WorkListItem[];
  filter?: Extract<LogistWorkFilter, "cancelled" | "completed">;
  key: string;
  title: string;
  totalCount: number;
}

function PendingWorkCard({ order }: { order: OrderListItem }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, []);
  const seconds = getUrgentWaitingSeconds(
    order.assignment?.confirmationExpiresAt ?? new Date(now).toISOString(),
    now,
  );
  const countdown = formatUrgentWaitingCountdown(seconds);
  return (
    <Pressable
      accessibilityLabel={`Відкрити очікування ${order.orderNumber}. Терміново. Залишилося ${countdown}`}
      onPress={() => router.push(`/(app)/logist/orders/${order.id}/waiting`)}
      style={[styles.plannedWorkCard, styles.pendingWorkCard, styles.virtualizedWorkCard]}
    >
      <View style={styles.plannedCardContent}>
        <View style={[styles.plannedCardHeader, styles.pendingCardHeader]}>
          <View style={[styles.plannedDocumentIcon, styles.pendingDocumentIcon]}>
            <SymbolView
              name={{ android: "notifications_active", ios: "bell.badge.fill", web: "notifications_active" }}
              size={23}
              tintColor={colors.danger}
            />
          </View>
          <View style={styles.plannedCardTitle}>
            <Text numberOfLines={1} style={styles.plannedNumber}>{order.orderNumber}</Text>
            <Text style={styles.plannedBoard}>
              <Text style={styles.plannedBoardStrong}>
                {order.assignedVehicle?.boardNumber ?? "Борт не вказано"}
              </Text>{" · "}{order.activeVehicleShift?.driver.name ?? "Водій не визначений"}
            </Text>
          </View>
        </View>
        <View style={[styles.plannedStatusBadge, styles.pendingStatusBadge]}>
          <Text numberOfLines={2} style={[styles.plannedStatus, styles.pendingStatus]}>
            Очікує{`\n`}підтвердження
          </Text>
        </View>
        <View style={styles.plannedOperationRow}>
          <SymbolView
            name={{ android: "location_on", ios: "mappin", web: "location_on" }}
            size={16}
            tintColor={colors.textMuted}
          />
          <Text numberOfLines={1} style={styles.plannedOperation}>
            {workOperationLabels[order.operationType]}
          </Text>
        </View>
        <View style={styles.plannedDivider} />
        <View style={styles.plannedPickupRow}>
          <SymbolView
            name={{ android: "schedule", ios: "clock", web: "schedule" }}
            size={18}
            tintColor={colors.attentionAccent}
          />
          <Text style={[styles.plannedPickup, styles.pendingPickup]}>
            Плановий час {formatTime(order.scheduledAt)}
          </Text>
          <View style={styles.pendingCountdownBlock}>
            <Text style={styles.pendingCountdownLabel}>До відповіді</Text>
            <Text style={styles.pendingCountdown}>{countdown}</Text>
          </View>
          <SymbolView
            name={{ android: "chevron_right", ios: "chevron.right", web: "chevron_right" }}
            size={18}
            tintColor={colors.textMuted}
          />
        </View>
      </View>
    </Pressable>
  );
}

function WorkOrderCard({ order, terminal }: { order: OrderListItem; terminal: boolean }) {
  const stage = getLogistWorkStage(order);
  const attention = terminal ? null : getWorkAttentionReason(order);
  const attentionPresentation = attention ? getAttentionPresentation(attention) : null;
  const cardIcon = getWorkCardIcon(order);
  const cancelled = order.status === "cancelled";
  return (
    <Pressable
      accessibilityLabel={`Відкрити замовлення ${order.orderNumber}${attentionPresentation ? `. Потребує уваги: ${attentionPresentation.title}` : ""}`}
      onPress={() => router.push(`/(app)/logist/orders/${order.id}`)}
      style={[
        styles.plannedWorkCard,
        terminal
          ? cancelled ? styles.cancelledWorkCard : styles.completedWorkCard
          : order.assignment?.status === "scheduled"
            ? styles.scheduledWorkCard
            : styles.activeWorkCard,
        attentionPresentation && styles.workAttentionCard,
        styles.virtualizedWorkCard,
      ]}
    >
      <View style={styles.plannedCardContent}>
        <View style={styles.plannedCardHeader}>
          <View style={[
            styles.plannedDocumentIcon,
            attentionPresentation && styles.attentionDocumentIcon,
            cancelled && styles.cancelledDocumentIcon,
          ]}>
            <SymbolView
              name={cardIcon}
              size={23}
              tintColor={cancelled
                ? colors.textSecondary
                : attentionPresentation ? colors.attentionAccent : colors.success}
            />
          </View>
          <View style={styles.plannedCardTitle}>
            <Text numberOfLines={1} style={styles.plannedNumber}>{order.orderNumber}</Text>
            <Text style={styles.plannedBoard}>
              <Text style={styles.plannedBoardStrong}>
                {order.assignedVehicle?.boardNumber ?? "Борт не вказано"}
              </Text>{" · "}{order.activeVehicleShift?.driver.name ?? "Немає активної зміни"}
            </Text>
          </View>
        </View>
        <View style={[
          styles.plannedStatusBadge,
          attentionPresentation && styles.attentionStatusBadge,
          cancelled && styles.cancelledStatusBadge,
        ]}>
          <Text numberOfLines={2} style={[
            styles.plannedStatus,
            attentionPresentation && styles.attentionStatus,
            cancelled && styles.cancelledStatus,
          ]}>
            {terminal ? stage : getWorkStatusBadgeLabel(stage)}
          </Text>
        </View>
        <View style={styles.plannedOperationRow}>
          <SymbolView
            name={{ android: "location_on", ios: "mappin", web: "location_on" }}
            size={16}
            tintColor={colors.textMuted}
          />
          <Text numberOfLines={1} style={styles.plannedOperation}>
            {workOperationLabels[order.operationType]}
          </Text>
        </View>
        <View style={styles.plannedDivider} />
        <View style={styles.plannedPickupRow}>
          <SymbolView
            name={{ android: "schedule", ios: "clock", web: "schedule" }}
            size={18}
            tintColor={cancelled
              ? colors.textSecondary
              : attentionPresentation ? colors.attentionAccent : colors.success}
          />
          <Text style={[
            styles.plannedPickup,
            attentionPresentation && styles.attentionPickup,
            cancelled && styles.cancelledPickup,
          ]}>
            Плановий час {formatTime(order.scheduledAt)}
            {order.scheduledEndAt ? ` — ${formatTime(order.scheduledEndAt)}` : ""}
          </Text>
          <SymbolView
            name={{ android: "chevron_right", ios: "chevron.right", web: "chevron_right" }}
            size={18}
            tintColor={colors.textMuted}
          />
        </View>
      </View>
      {attentionPresentation ? (
        <AttentionFooter message={`Потребує уваги: ${attentionPresentation.shortLabel}`} />
      ) : null}
    </Pressable>
  );
}

function WorkArchiveFooter({ archive }: {
  archive: ReturnType<typeof useOrderArchive>;
}) {
  if (archive.status === "loading_more") {
    return <ActivityIndicator color={colors.primary} style={styles.workArchiveFooter} />;
  }
  if (archive.error && archive.items.length > 0) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => void (archive.hasMore ? archive.loadMore() : archive.refresh())}
      >
        <Text style={[styles.placeholderText, styles.workArchiveFooter]}>
          Не вдалося оновити архів. Натисніть, щоб повторити.
        </Text>
      </Pressable>
    );
  }
  return null;
}

function WorkLoadingState() {
  return (
    <View style={styles.workStateCard}>
      <ActivityIndicator color={colors.primary} />
      <Text style={styles.workStateTitle}>Завантажуємо замовлення</Text>
      <Text style={styles.workStateText}>
        Отримуємо актуальні призначення та статуси рейсів.
      </Text>
    </View>
  );
}

function WorkErrorState({ onRetry }: { onRetry(): void }) {
  return (
    <View
      accessibilityRole="alert"
      style={[styles.workStateCard, styles.workErrorCard]}
    >
      <Text style={styles.workStateTitle}>
        Не вдалося завантажити замовлення
      </Text>
      <Text style={styles.workStateText}>
        Перевірте з’єднання із сервером і спробуйте ще раз.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onRetry}
        style={({ pressed }) => [
          styles.workRetryButton,
          pressed && styles.filterChipPressed,
        ]}
      >
        <Text style={styles.workRetryText}>Повторити</Text>
      </Pressable>
    </View>
  );
}

function WorkStaleDataNotice({
  lastSuccessfulSyncAt,
  onRetry,
}: {
  lastSuccessfulSyncAt: string;
  onRetry(): void;
}) {
  return (
    <View accessibilityRole="alert" style={styles.workStaleNotice}>
      <View style={styles.workStaleCopy}>
        <Text style={styles.workStaleTitle}>Дані можуть бути застарілими</Text>
        <Text style={styles.workStaleText}>
          Остання успішна синхронізація: {formatSyncTime(lastSuccessfulSyncAt)}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onRetry}
        style={({ pressed }) => [
          styles.workStaleRetry,
          pressed && styles.filterChipPressed,
        ]}
      >
        <Text style={styles.workStaleRetryText}>Повторити</Text>
      </Pressable>
    </View>
  );
}

function LogistResourcesPage() {
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullRefreshInFlightRef = useRef(false);
  const [selectedResourceTab, setSelectedResourceTab] = useState<"vehicles" | "drivers">("vehicles");
  const resourcesPagerRef = useAnimatedRef<Animated.ScrollView>();
  const vehicleListRef = useRef<SectionList<LogistVehicleResourceItem, VehicleResourceSection>>(null);
  const driverListRef = useRef<SectionList<LogistDriverResourceItem, DriverResourceSection>>(null);
  const activeResourceTabIndexRef = useRef(0);
  const [isResourcePagerTransitioning, setIsResourcePagerTransitioning] = useState(false);
  const [resourceSegmentedWidth, setResourceSegmentedWidth] = useState(0);
  const resourceTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { width: resourcesViewportWidth } = useWindowDimensions();
  const resourcePageWidth = Math.max(resourcesViewportWidth - 32, 1);
  const resourceTabProgress = useSharedValue(0);
  const resourceTabTransitioning = useSharedValue(false);
  const resources = useLogistResources();
  const drivers = useLogistDrivers(resources.vehiclesState);
  const resourceSections = useMemo<VehicleResourceSection[]>(
    () => getLogistResourceSections(resources.items)
      .filter((section) => section.items.length > 0)
      .map((section) => ({ data: section.items, key: section.key })),
    [resources.items],
  );
  const driverSections = useMemo<DriverResourceSection[]>(
    () => getLogistDriverSections(drivers.items)
      .filter((section) => section.items.length > 0)
      .map((section) => ({ data: section.items, key: section.key })),
    [drivers.items],
  );
  const refreshResources = useCallback(
    async () => {
      if (pullRefreshInFlightRef.current) return;
      pullRefreshInFlightRef.current = true;
      setPullRefreshing(true);
      try {
        await Promise.all([resources.refresh(), drivers.refresh()]);
      } finally {
        pullRefreshInFlightRef.current = false;
        setPullRefreshing(false);
      }
    },
    [drivers, resources],
  );

  useEffect(() => () => {
    if (resourceTransitionTimerRef.current) clearTimeout(resourceTransitionTimerRef.current);
  }, []);

  useEffect(() => {
    resourcesPagerRef.current?.scrollTo({
      animated: false,
      x: activeResourceTabIndexRef.current * resourcePageWidth,
      y: 0,
    });
    resourceTabProgress.value = activeResourceTabIndexRef.current;
  }, [resourcePageWidth, resourceTabProgress, resourcesPagerRef]);

  useAnimatedReaction(
    () => ({
      offset: resourceTabProgress.value * resourcePageWidth,
      transitioning: resourceTabTransitioning.value,
    }),
    ({ offset, transitioning }) => {
      if (transitioning) scrollTo(resourcesPagerRef, offset, 0, false);
    },
    [resourcePageWidth],
  );

  const resourcePagerScrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (resourcePageWidth > 0 && !resourceTabTransitioning.value) {
        // eslint-disable-next-line react-hooks/immutability
        resourceTabProgress.value = Math.max(0, Math.min(event.contentOffset.x / resourcePageWidth, 1));
      }
    },
  });
  const resourceTabIndicatorStyle = useAnimatedStyle(() => ({
    transform: [{
      translateX: resourceTabProgress.value * Math.max((resourceSegmentedWidth - 6) / 2, 0),
    }],
  }));

  const selectResourceTab = useCallback((tab: "vehicles" | "drivers") => {
    const index = tab === "vehicles" ? 0 : 1;
    if (index === activeResourceTabIndexRef.current || resourcePageWidth <= 0) return;
    activeResourceTabIndexRef.current = index;
    setSelectedResourceTab(tab);
    setIsResourcePagerTransitioning(true);
    // eslint-disable-next-line react-hooks/immutability
    resourceTabTransitioning.value = true;
    // eslint-disable-next-line react-hooks/immutability
    resourceTabProgress.value = withTiming(index, {
      duration: APP_PAGE_TRANSITION_DURATION_MS,
      easing: APP_PAGE_TRANSITION_EASING,
      reduceMotion: ReduceMotion.System,
    });
    if (resourceTransitionTimerRef.current) clearTimeout(resourceTransitionTimerRef.current);
    resourceTransitionTimerRef.current = setTimeout(() => {
      resourceTransitionTimerRef.current = null;
      resourceTabTransitioning.value = false;
      setIsResourcePagerTransitioning(false);
    }, APP_PAGE_TRANSITION_DURATION_MS + 32);
  }, [resourcePageWidth, resourceTabProgress, resourceTabTransitioning]);

  const finishResourcePagerScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (isResourcePagerTransitioning) return;
      const index = event.nativeEvent.contentOffset.x >= resourcePageWidth / 2 ? 1 : 0;
      activeResourceTabIndexRef.current = index;
      setSelectedResourceTab(index === 1 ? "drivers" : "vehicles");
      resourcesPagerRef.current?.scrollTo({ animated: false, x: index * resourcePageWidth, y: 0 });
      // eslint-disable-next-line react-hooks/immutability
      resourceTabProgress.value = index;
    },
    [isResourcePagerTransitioning, resourcePageWidth, resourceTabProgress, resourcesPagerRef],
  );

  const scrollToVehicleSection = useCallback((key: LogistResourceSectionKey) => {
    const sectionIndex = resourceSections.findIndex((section) => section.key === key);
    if (sectionIndex >= 0) {
      vehicleListRef.current?.scrollToLocation({
        animated: true,
        itemIndex: 0,
        sectionIndex,
        viewOffset: 8,
      });
    }
  }, [resourceSections]);
  const scrollToDriverSection = useCallback((key: LogistDriverSectionKey) => {
    const sectionIndex = driverSections.findIndex((section) => section.key === key);
    if (sectionIndex >= 0) {
      driverListRef.current?.scrollToLocation({
        animated: true,
        itemIndex: 0,
        sectionIndex,
        viewOffset: 8,
      });
    }
  }, [driverSections]);

  return (
    <View style={styles.resourcesContainer}>
      <Text style={styles.pageTitle}>Ресурси</Text>
      <View
        accessibilityRole="tablist"
        onLayout={(event) => setResourceSegmentedWidth(event.nativeEvent.layout.width)}
        style={styles.resourceSegmentedControl}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.resourceSegmentIndicator,
            { width: Math.max((resourceSegmentedWidth - 6) / 2, 0) },
            resourceTabIndicatorStyle,
          ]}
        />
        <Pressable
          accessibilityLabel="Борти"
          accessibilityRole="tab"
          accessibilityState={{ selected: selectedResourceTab === "vehicles" }}
          onPress={() => selectResourceTab("vehicles")}
          style={({ pressed }) => [styles.resourceSegment, pressed && styles.resourcePressablePressed]}
        >
          <SymbolView
            fallback={<Text style={styles.resourceSegmentFallback}>▣</Text>}
            name={{ android: "directions_car", ios: "car.fill", web: "directions_car" }}
            size={17}
            tintColor={selectedResourceTab === "vehicles" ? colors.primary : colors.textSecondary}
          />
          <Text style={[
            styles.resourceSegmentText,
            selectedResourceTab === "vehicles" && styles.resourceSegmentTextSelected,
          ]}>Борти</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Водії"
          accessibilityRole="tab"
          accessibilityState={{ selected: selectedResourceTab === "drivers" }}
          onPress={() => selectResourceTab("drivers")}
          style={({ pressed }) => [styles.resourceSegment, pressed && styles.resourcePressablePressed]}
        >
          <SymbolView
            fallback={<Text style={styles.resourceSegmentFallback}>◯</Text>}
            name={{ android: "person", ios: "person", web: "person" }}
            size={17}
            tintColor={selectedResourceTab === "drivers" ? colors.primary : colors.textSecondary}
          />
          <Text style={[
            styles.resourceSegmentText,
            selectedResourceTab === "drivers" && styles.resourceSegmentTextSelected,
          ]}>Водії</Text>
        </Pressable>
      </View>

      <Animated.ScrollView
        alwaysBounceHorizontal={false}
        bounces={false}
        contentContainerStyle={styles.resourcePagerContent}
        directionalLockEnabled
        horizontal
        nestedScrollEnabled
        onMomentumScrollEnd={finishResourcePagerScroll}
        onScroll={resourcePagerScrollHandler}
        overScrollMode="never"
        pagingEnabled
        ref={resourcesPagerRef}
        scrollEnabled={!isResourcePagerTransitioning}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        style={[styles.resourcePager, { width: resourcePageWidth }]}
      >
        <View
          accessibilityElementsHidden={selectedResourceTab !== "vehicles"}
          importantForAccessibility={selectedResourceTab === "vehicles" ? "auto" : "no-hide-descendants"}
          pointerEvents={selectedResourceTab === "vehicles" ? "auto" : "none"}
          style={[styles.resourcePage, { width: resourcePageWidth }]}
        >
          <SectionList
            contentContainerStyle={styles.resourceListContent}
            initialNumToRender={8}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={<>
              <View style={styles.resourceMetrics}>
                <ResourceMetric
                  icon={{ android: "task_alt", ios: "checkmark.circle", web: "task_alt" }}
                  label="Вільні"
                  onPress={() => scrollToVehicleSection("free")}
                  tone="success"
                  value={resources.summary.freeVehicles}
                />
                <ResourceMetric
                  icon={{ android: "schedule", ios: "clock", web: "schedule" }}
                  label="На зміні"
                  onPress={() => scrollToVehicleSection("working")}
                  tone="info"
                  value={resources.summary.activeShifts}
                />
                <ResourceMetric
                  icon={{ android: "build", ios: "wrench.and.screwdriver", web: "build" }}
                  label="На ремонті"
                  onPress={() => scrollToVehicleSection("broken")}
                  tone="danger"
                  value={resources.summary.repairVehicles}
                />
              </View>
              {resources.isInitialLoading ? (
                <ResourceStateCard loading message="Завантажуємо борти…" />
              ) : null}
              {!resources.isInitialLoading && resources.error ? (
                <ResourceStateCard message="Перевірте підключення та оновіть список." title="Не вдалося завантажити борти" />
              ) : null}
              {!resources.isInitialLoading && !resources.error && resources.items.length === 0 ? (
                <ResourceStateCard message="Коли борти стануть доступними, вони з’являться тут." title="Поки що немає даних" />
              ) : null}
            </>}
            maxToRenderPerBatch={8}
            ref={vehicleListRef}
            refreshControl={<RefreshControl
              onRefresh={() => void refreshResources()}
              refreshing={pullRefreshing}
              tintColor={colors.primary}
            />}
            renderItem={({ item }) => (
              <View style={styles.resourceVirtualizedCard}>
                <LogistVehicleResourceCard
                  item={item}
                  onPress={() => router.push(`/(app)/logist/resources/${item.id}`)}
                />
              </View>
            )}
            renderSectionHeader={({ section }) => (
              <ResourceSectionHeader
                cardGap
                count={section.data.length}
                title={section.key === "free"
                  ? "Вільні"
                  : section.key === "working" ? "Виконують замовлення" : "Несправні"}
              />
            )}
            sections={resourceSections}
            showsVerticalScrollIndicator={false}
            stickySectionHeadersEnabled={false}
            windowSize={7}
          />
        </View>
        <View
          accessibilityElementsHidden={selectedResourceTab !== "drivers"}
          importantForAccessibility={selectedResourceTab === "drivers" ? "auto" : "no-hide-descendants"}
          pointerEvents={selectedResourceTab === "drivers" ? "auto" : "none"}
          style={[styles.resourcePage, { width: resourcePageWidth }]}
        >
          <SectionList
            contentContainerStyle={styles.resourceListContent}
            initialNumToRender={12}
            keyExtractor={(item) => item.user.id}
            ListHeaderComponent={<>
              <View style={styles.resourceMetrics}>
                <ResourceMetric
                  icon={{ android: "schedule", ios: "clock.badge.checkmark", web: "schedule" }}
                  label="На зміні"
                  onPress={() => scrollToDriverSection("on_shift")}
                  tone="success"
                  value={drivers.summary.onShift}
                />
                <ResourceMetric
                  icon={{ android: "person_off", ios: "person.crop.circle.badge.xmark", web: "person_off" }}
                  label="Не на зміні"
                  onPress={() => scrollToDriverSection("off_shift")}
                  tone="info"
                  value={drivers.summary.offShift}
                />
              </View>
              {drivers.isInitialLoading ? (
                <ResourceStateCard loading message="Завантажуємо водіїв…" />
              ) : null}
              {!drivers.isInitialLoading && drivers.error ? (
                <ResourceStateCard message="Перевірте підключення та оновіть список." title="Не вдалося завантажити водіїв" />
              ) : null}
              {!drivers.isInitialLoading && !drivers.error && drivers.items.length === 0 ? (
                <ResourceStateCard message="Коли водії стануть доступними, вони з’являться тут." title="Поки що немає даних" />
              ) : null}
            </>}
            maxToRenderPerBatch={10}
            ref={driverListRef}
            refreshControl={<RefreshControl
              onRefresh={() => void refreshResources()}
              refreshing={pullRefreshing}
              tintColor={colors.primary}
            />}
            renderItem={({ index, item, section }) => (
              <AdminUserRow
                isFirst={index === 0}
                isLast={index === section.data.length - 1}
                onPress={() => router.push(`/(app)/logist/resources/drivers/${item.user.id}`)}
                user={item.user}
                vehicle={item.vehicle}
                virtualized
              />
            )}
            renderSectionHeader={({ section }) => (
              <ResourceSectionHeader
                count={section.data.length}
                title={section.key === "on_shift" ? "На зміні" : "Не на зміні"}
              />
            )}
            sections={driverSections}
            showsVerticalScrollIndicator={false}
            stickySectionHeadersEnabled={false}
            windowSize={7}
          />
        </View>
      </Animated.ScrollView>
    </View>
  );
}

interface VehicleResourceSection {
  data: readonly LogistVehicleResourceItem[];
  key: LogistResourceSectionKey;
}

interface DriverResourceSection {
  data: readonly LogistDriverResourceItem[];
  key: LogistDriverSectionKey;
}

function ResourceSectionHeader({
  cardGap = false,
  count,
  title,
}: {
  cardGap?: boolean;
  count: number;
  title: string;
}) {
  return (
    <View style={[
      styles.resourceStatusSectionHeader,
      cardGap && styles.resourceStatusSectionHeaderWithCardGap,
    ]}>
      <Text style={styles.resourceStatusSectionTitle}>{title} ({count})</Text>
      <View style={styles.resourceStatusSectionRule} />
    </View>
  );
}

function ResourceMetric({
  icon,
  label,
  onPress,
  tone,
  value,
}: {
  icon: SymbolViewProps["name"];
  label: string;
  onPress(): void;
  tone: "success" | "info" | "danger";
  value: number;
}) {
  return (
    <Pressable
      accessibilityLabel={`${label}, ${value}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.resourceMetricCard,
        pressed && styles.resourcePressablePressed,
      ]}
    >
      <View
        style={[
          styles.resourceMetricIcon,
          tone === "success"
            ? styles.resourceMetricIconSuccess
            : tone === "danger"
              ? styles.resourceMetricIconDanger
              : styles.resourceMetricIconInfo,
        ]}
      >
        <SymbolView
          fallback={<Text>•</Text>}
          name={icon}
          size={18}
          tintColor={
            tone === "success"
              ? colors.success
              : tone === "danger"
                ? colors.danger
                : colors.info
          }
        />
      </View>
      <View style={styles.resourceMetricCopy}>
        <Text
          style={[
            styles.resourceMetricValue,
            tone === "success"
              ? styles.resourceMetricValueSuccess
              : tone === "danger"
                ? styles.resourceMetricValueDanger
                : styles.resourceMetricValueInfo,
          ]}
        >
          {value}
        </Text>
        <Text style={styles.resourceMetricLabel}>{label}</Text>
      </View>
    </Pressable>
  );
}

function ResourceStateCard({
  loading = false,
  message,
  title,
}: {
  loading?: boolean;
  message: string;
  title?: string;
}) {
  return (
    <View style={styles.resourceStateCard}>
      {loading ? <ActivityIndicator color={colors.primary} /> : null}
      {title ? <Text style={styles.resourceStateTitle}>{title}</Text> : null}
      <Text style={styles.resourceStateText}>{message}</Text>
    </View>
  );
}

function LogistAccountPage({
  errorMessage,
  isBusy,
  onSignOut,
  user,
}: {
  errorMessage: string | null;
  isBusy: boolean;
  onSignOut(): void;
  user: AuthSessionUser;
}) {
  return (
    <WorkspaceAccountPage
      errorMessage={errorMessage}
      loading={isBusy}
      onSignOut={onSignOut}
      roleLabel="Логіст"
      sessionDescription="Завершити поточну сесію логіста."
      subtitle="Особиста інформація логіста"
      user={user}
    />
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, overflow: "hidden", backgroundColor: colors.canvas },
  workspace: { flex: 1 },
  pagesViewport: { flex: 1, overflow: "hidden" },
  pager: { flex: 1 },
  pagerContent: { flexDirection: "row" },
  page: { height: "100%" },
  tabBarDock: {
    backgroundColor: colors.canvas,
    paddingHorizontal: 12,
    paddingTop: 7,
  },
  centered: { flex: 1, justifyContent: "center", gap: 16, padding: 24 },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: "800" },
  emptyText: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
  placeholderPage: { flex: 1, justifyContent: "center", padding: 20 },
  placeholderCard: {
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 21,
    backgroundColor: colors.surface,
    padding: 28,
    ...shadows.card,
  },
  placeholderIcon: { color: colors.primary, fontSize: 27, fontWeight: "800" },
  placeholderTitle: {
    marginTop: 10,
    color: colors.text,
    fontSize: 20,
    fontWeight: "800",
  },
  placeholderText: {
    marginTop: 7,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
  },
  workContent: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 18,
  },
  workHeader: { gap: 12 },
  workStateCard: {
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 19,
    backgroundColor: colors.surface,
    padding: 24,
    ...shadows.card,
  },
  workErrorCard: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSurface,
  },
  workStateTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
  workStateText: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
  workRetryButton: {
    marginTop: 2,
    borderRadius: 10,
    backgroundColor: colors.primary,
    paddingHorizontal: 15,
    paddingVertical: 9,
  },
  workRetryText: {
    color: colors.onPrimary,
    fontSize: 12,
    fontWeight: "800",
  },
  workStaleNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.warningAccent,
    borderRadius: 14,
    backgroundColor: colors.warningSoft,
    padding: 12,
  },
  workStaleCopy: { flex: 1, gap: 3 },
  workStaleTitle: {
    color: colors.warning,
    fontSize: 13,
    fontWeight: "800",
  },
  workStaleText: {
    color: colors.warning,
    fontSize: 11,
    lineHeight: 16,
  },
  workStaleRetry: {
    borderWidth: 1,
    borderColor: colors.warning,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  workStaleRetryText: {
    color: colors.warning,
    fontSize: 11,
    fontWeight: "800",
  },
  searchField: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 17,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
  },
  searchFallback: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: "800",
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 13,
    fontWeight: "600",
    paddingVertical: 9,
  },
  clearSearchButton: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  filterChipPressed: { opacity: 0.78 },
  clearSearchFallback: {
    color: colors.textSecondary,
    fontSize: 18,
    fontWeight: "800",
  },
  workFiltersScroll: { flexGrow: 0 },
  workFiltersContent: {
    alignItems: "center",
    gap: 7,
    paddingBottom: 1,
    paddingHorizontal: 1,
  },
  workFilter: {
    alignSelf: "flex-start",
    flexShrink: 0,
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    paddingHorizontal: 11,
  },
  workFilterSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  workFilterText: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: "800",
    flexShrink: 0,
  },
  workFilterTextSelected: { color: colors.onPrimary },
  workFilterCount: {
    minWidth: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 5,
  },
  workFilterCountSelected: { backgroundColor: colors.primaryElevated },
  workFilterCountText: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: "800",
  },
  workFilterCountTextSelected: { color: colors.onPrimary },
  workSection: { gap: 10 },
  workSectionHeader: {
    marginTop: 18,
    marginBottom: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  workSectionAction: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  workArchiveFooter: { marginVertical: 14 },
  virtualizedWorkCard: { marginBottom: 11 },
  workCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  pendingNumber: { color: colors.primary, fontSize: 16, fontWeight: "800" },
  pendingBoard: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "700",
    marginTop: 5,
  },
  workStatus: {
    color: colors.successStrong,
    fontSize: 11,
    fontWeight: "800",
    textAlign: "right",
  },
  workOperation: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 7,
  },
  plannedWorkCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 19,
    borderWidth: 1,
    overflow: "hidden",
    ...shadows.card,
  },
  plannedCardContent: { padding: 10 },
  plannedCardHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    paddingRight: 84,
  },
  pendingCardHeader: { paddingRight: 116 },
  plannedDocumentIcon: {
    alignItems: "center",
    backgroundColor: colors.successSoft,
    borderRadius: 14,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  attentionDocumentIcon: { backgroundColor: colors.attentionAccentSoft },
  plannedCardTitle: { flex: 1, gap: 3, minWidth: 0 },
  plannedNumber: { color: colors.text, fontSize: 16, fontWeight: "800" },
  plannedBoard: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 16,
  },
  plannedBoardStrong: { color: colors.textSecondary, fontWeight: "800" },
  plannedStatusBadge: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: colors.successSoft,
    borderRadius: 10,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    position: "absolute",
    right: 14,
    top: 14,
  },
  plannedStatus: {
    color: colors.success,
    fontSize: 9,
    fontWeight: "800",
    lineHeight: 11,
    textAlign: "center",
  },
  attentionStatusBadge: { backgroundColor: colors.attentionAccentSoft },
  attentionStatus: { color: colors.attentionAccent },
  plannedOperationRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginTop: 12,
  },
  plannedOperation: {
    color: colors.textMuted,
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
  },
  plannedDivider: {
    backgroundColor: colors.borderSubtle,
    height: 1,
    marginVertical: 11,
  },
  plannedPickupRow: { alignItems: "center", flexDirection: "row", gap: 10 },
  plannedPickup: {
    color: colors.success,
    flex: 1,
    fontSize: 14,
    fontWeight: "800",
  },
  attentionPickup: { color: colors.attentionAccent },
  pendingWorkCard: { borderColor: colors.danger },
  pendingDocumentIcon: {
    alignSelf: "flex-start",
    backgroundColor: colors.dangerSoft,
  },
  pendingStatusBadge: { backgroundColor: colors.dangerSoft },
  pendingStatus: { color: colors.dangerStrong },
  pendingPickup: { color: colors.attentionAccent, fontSize: 13 },
  pendingCountdownBlock: { alignItems: "flex-end" },
  pendingCountdownLabel: {
    color: colors.textMuted,
    fontSize: 8,
    fontWeight: "700",
    lineHeight: 10,
  },
  pendingCountdown: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "800",
    lineHeight: 16,
  },
  confirmedCard: {
    backgroundColor: colors.surface,
    borderColor: colors.success,
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    ...shadows.card,
  },
  confirmedStage: {
    color: colors.successStrong,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 8,
  },
  cancelledWorkCard: { borderColor: colors.borderInteractive },
  completedWorkCard: { borderColor: colors.success },
  scheduledWorkCard: { borderColor: colors.primaryText },
  activeWorkCard: { borderColor: colors.success },
  cancelledDocumentIcon: { backgroundColor: colors.surfaceMuted },
  cancelledStatusBadge: { backgroundColor: colors.surfaceMuted },
  cancelledStatus: { color: colors.textSecondary },
  cancelledPickup: { color: colors.textSecondary },
  cancelledWorkStatus: { color: colors.textSecondary },
  workAttentionCard: { borderColor: colors.attentionAccent },
  resourcesContent: {
    flexGrow: 1,
    gap: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 22,
  },
  resourcesContainer: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  eyebrow: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1,
  },
  pageTitle: {
    marginTop: 3,
    color: colors.text,
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  pageSubtitle: {
    marginTop: 4,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  resourceSegmentedControl: {
    flexDirection: "row",
    height: 50,
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 15,
    backgroundColor: colors.primarySofter,
    padding: 3,
    overflow: "hidden",
  },
  resourceSegment: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 11,
    zIndex: 1,
  },
  resourceSegmentIndicator: {
    position: "absolute",
    top: 3,
    bottom: 3,
    left: 3,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  resourceSegmentText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: "800",
  },
  resourceSegmentTextSelected: { color: colors.primary },
  resourceSegmentFallback: {
    color: colors.textSecondary,
    fontSize: 16,
    fontWeight: "800",
  },
  resourcePressablePressed: { opacity: 0.76 },
  resourceMetrics: { flexDirection: "row", gap: 8, marginTop: 18 },
  resourcePager: {
    flex: 1,
    minHeight: 0,
    marginTop: 0,
    backgroundColor: colors.canvas,
    overflow: "hidden",
  },
  resourcePagerContent: { flexDirection: "row", flexGrow: 1 },
  resourcePage: {
    flexShrink: 0,
    height: "100%",
    minHeight: 0,
    backgroundColor: colors.canvas,
    overflow: "hidden",
  },
  resourceListContent: { paddingBottom: 22 },
  resourceVirtualizedCard: { marginBottom: 11 },
  resourceMetricCard: {
    flex: 1,
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  resourceMetricIcon: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
  resourceMetricIconSuccess: { backgroundColor: colors.successSoft },
  resourceMetricIconInfo: { backgroundColor: colors.infoSoft },
  resourceMetricIconDanger: { backgroundColor: colors.dangerSoft },
  resourceMetricCopy: { flex: 1, minWidth: 0 },
  resourceMetricValue: { fontSize: 22, fontWeight: "800", lineHeight: 25 },
  resourceMetricValueSuccess: { color: colors.success },
  resourceMetricValueInfo: { color: colors.info },
  resourceMetricValueDanger: { color: colors.danger },
  resourceMetricLabel: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 13,
  },
  sectionTitle: { color: colors.text, fontSize: 20, fontWeight: "800" },
  sectionHint: { marginTop: 3, color: colors.textMuted, fontSize: 12 },
  resourceVehicleList: { gap: 18, marginTop: 14 },
  resourceStatusSection: { gap: 9 },
  resourceStatusSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    marginTop: 18,
  },
  resourceStatusSectionHeaderWithCardGap: { marginBottom: 9 },
  resourceStatusSectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "800",
  },
  resourceStatusSectionRule: {
    flex: 1,
    height: 1,
    backgroundColor: colors.divider,
  },
  resourceStatusSectionCards: { gap: 11 },
  resourceVehicleCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
    padding: 14,
  },
  resourceVehicleTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  resourceVehicleTitleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
  },
  resourceStatusDot: { width: 10, height: 10, marginTop: 7, borderRadius: 5 },
  resourceStatusDotDanger: { backgroundColor: colors.danger },
  resourceStatusDotInfo: { backgroundColor: colors.info },
  resourceStatusDotMuted: { backgroundColor: colors.borderInteractive },
  resourceStatusDotSuccess: { backgroundColor: colors.successDot },
  resourceStatusDotWarning: { backgroundColor: colors.warningAccent },
  resourceVehicleTitleCopy: { flex: 1, minWidth: 0 },
  resourceVehicleModel: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "800",
    lineHeight: 21,
  },
  resourceVehicleNumber: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 14,
  },
  resourceVehicleMetaRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginTop: 2,
  },
  resourceClassBadge: {
    alignSelf: "flex-start",
    borderRadius: 6,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  resourceClassText: {
    color: colors.textSecondary,
    fontSize: 9,
    fontWeight: "800",
  },
  resourceVehicleStatusGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  resourceStatusBadge: {
    maxWidth: 104,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  resourceStatusBadgeDanger: { backgroundColor: colors.dangerSoft },
  resourceStatusBadgeInfo: { backgroundColor: colors.infoSoft },
  resourceStatusBadgeMuted: { backgroundColor: colors.surfaceMuted },
  resourceStatusBadgeSuccess: { backgroundColor: colors.successSoft },
  resourceStatusBadgeWarning: { backgroundColor: colors.warningSoft },
  resourceStatusText: {
    fontSize: 9,
    fontWeight: "800",
    lineHeight: 11,
    textAlign: "center",
  },
  resourceStatusTextDanger: { color: colors.danger },
  resourceStatusTextInfo: { color: colors.info },
  resourceStatusTextMuted: { color: colors.textSecondary },
  resourceStatusTextSuccess: { color: colors.success },
  resourceStatusTextWarning: { color: colors.warning },
  resourceChevronFallback: {
    color: colors.textSecondary,
    fontSize: 25,
    lineHeight: 24,
  },
  resourceInfoColumns: { flexDirection: "row", gap: 12, marginTop: 17 },
  resourceInfoColumn: { flex: 1, minWidth: 0 },
  resourceColumnDivider: {
    width: 1,
    marginVertical: 1,
    backgroundColor: colors.divider,
  },
  resourceInfoLabel: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: "700",
  },
  resourceInfoValue: {
    marginTop: 4,
    color: colors.text,
    fontSize: 13,
    fontWeight: "800",
    lineHeight: 17,
  },
  resourceInfoMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 7,
  },
  resourceInfoMeta: {
    color: colors.textSecondary,
    fontSize: 9,
    fontWeight: "600",
    lineHeight: 13,
  },
  resourceMetaFallback: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  resourceCurrentOrderOperation: {
    marginTop: 7,
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
  },
  resourceDivider: {
    height: 1,
    marginVertical: 12,
    backgroundColor: colors.divider,
  },
  resourceBottomColumns: { flexDirection: "row", gap: 12 },
  resourceBottomColumn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
  },
  resourceBottomCopy: { flex: 1, minWidth: 0 },
  resourceBottomLabel: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: "700",
  },
  resourceBottomValue: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
  },
  resourceRepairBlock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 20,
    paddingTop: 2,
    paddingBottom: 3,
  },
  resourceRepairCopy: { flex: 1 },
  resourceRepairLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "800",
  },
  resourceRepairText: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  resourceRepairFallback: {
    color: colors.danger,
    fontSize: 18,
    fontWeight: "800",
  },
  resourceStateCard: {
    alignItems: "center",
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
    padding: 24,
  },
  resourceStateTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "800",
    textAlign: "center",
  },
  resourceStateText: {
    marginTop: 8,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
});
