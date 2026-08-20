import {
  PROJECT_TIME_ZONE,
  getAuthUserDisplayName,
  type AuthSessionUser,
} from "@project-fleet/shared";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextStyle,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import Animated, {
  ReduceMotion,
  runOnJS,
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
import { AttentionFooter } from "@/components/ui/AttentionFooter";
import { AdminUserList } from "@/features/admin/AdminUserList";
import {
  MobileWorkspaceTabBar,
  type MobileWorkspaceTab,
} from "@/components/navigation/MobileWorkspaceTabBar";
import {
  APP_PAGE_TRANSITION_DURATION_MS,
  APP_PAGE_TRANSITION_EASING,
} from "@/constants/motion";
import { colors, shadows } from "@/constants/theme";
import { useAuth } from "@/state/AuthProvider";
import { useAppServices } from "@/state/AppServicesProvider";
import { useOrders } from "@/state/OrdersProvider";
import type { OrderListItem } from "@/services/orders/ordersModel";
import { getAttentionPresentation } from "./logistAttentionModel";
import {
  getLogistDriverSections,
  type LogistDriverSectionKey,
} from "./logistDriversModel";
import {
  formatLogistResourceSchedule,
  formatLogistResourceTime,
  getLogistResourceOperationLabel,
  getLogistResourceSections,
  type LogistResourceSectionKey,
  type LogistResourceStatusTone,
  type LogistVehicleResourceItem,
} from "./logistResourcesModel";
import {
  formatUrgentWaitingCountdown,
  getUrgentWaitingSeconds,
} from "./logistUrgentWaitingModel";
import { matchesLogistOrderQuery } from "./logistQueueModel";
import { useLogistResources } from "./useLogistResources";
import { useLogistDrivers } from "./useLogistDrivers";

import { LogistQueuePage } from "./LogistQueuePage";
import {
  getLogistWorkStage,
  getLogistWorkFilterCounts,
  getLogistWorkTerminalOrders,
  getWorkAttentionReason,
  isAssignedWorkOrder,
  isPendingUrgentWorkOrder,
  logistWorkFilterLabels,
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

const PENDING_URGENT_DETAIL_REFRESH_INTERVAL_MS = 2_000;

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString("uk-UA", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: PROJECT_TIME_ZONE,
  });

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

const getResourceStatusBadgeLabel = (label: string) =>
  label === "До призначення" ? "До\nпризначення" : label;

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
  const { currentUser, isBusy, signOut, clearError } = useAuth();
  const pagerRef = useAnimatedRef<Animated.ScrollView>();
  const activeTabIndexRef = useRef(initialTabIndex);
  const [activeTabIndex, setActiveTabIndex] = useState(initialTabIndex);
  const [mountedTabIndexes, setMountedTabIndexes] = useState<ReadonlySet<number>>(
    () => new Set([initialTabIndex]),
  );
  const [isPagerTransitioning, setIsPagerTransitioning] = useState(false);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const tabProgress = useSharedValue(0);
  const tabTransitioning = useSharedValue(false);

  const handleExit = async () => {
    clearError();
    if (await signOut({ activeShiftHandling: "none" })) {
      router.replace("/");
    }
  };

  const setPagerTransitioning = useCallback((next: boolean) => {
    setIsPagerTransitioning((current) => (current === next ? current : next));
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
        (finished) => {
          if (finished) {
            tabTransitioning.value = false;
            runOnJS(setPagerTransitioning)(false);
          }
        },
      );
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
          <ActionButton onPress={() => void handleExit()}>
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
                <LogistWorkPage isActive={activeTabIndex === 1} />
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
                  isBusy={isBusy}
                  onSignOut={() => void handleExit()}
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
    </SafeAreaView>
  );
}

function LogistWorkPage({ isActive }: { isActive: boolean }) {
  const { config } = useAppServices();
  const {
    ensureLoaded,
    getOrder,
    orderIds,
    ordersById,
    reloadSilently,
    status,
    timeoutPendingUrgentAssignment,
  } = useOrders();
  const [now, setNow] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<LogistWorkFilter>("all");
  const filtersScrollRef = useRef<ScrollView>(null);
  const filterLayouts = useRef<
    Partial<Record<LogistWorkFilter, { width: number; x: number }>>
  >({});
  const timeoutKeys = useRef(new Set<string>());
  const pendingDetailRefreshes = useRef(new Set<string>());
  const lastPendingDetailRefreshAt = useRef(0);
  useEffect(() => {
    void ensureLoaded();
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, [ensureLoaded]);
  useEffect(() => {
    // The backend worker changes an expired pending assignment server-side.
    // Refresh only while this tab is visible so the card moves to the queue
    // without keeping a hidden workspace page in a request loop.
    if (config.apiMode !== "http" || !isActive) return;
    void reloadSilently();
    const interval = setInterval(() => {
      void reloadSilently();
    }, 2_000);
    return () => clearInterval(interval);
  }, [config.apiMode, isActive, reloadSilently]);
  const allOrders = orderIds.map((id) => ordersById[id]);
  const allPending = allOrders.filter(
    (order) =>
      isPendingUrgentWorkOrder(order) &&
      Boolean(order.assignment?.confirmationExpiresAt),
  );
  const allActiveOrders = allOrders.filter(isAssignedWorkOrder);
  const allCancelledOrders = getLogistWorkTerminalOrders(
    allOrders,
    "cancelled",
  );
  const allCompletedOrders = getLogistWorkTerminalOrders(
    allOrders,
    "completed",
  );
  const pending = allPending.filter((order) =>
    matchesLogistOrderQuery(order, query),
  );
  const activeOrders = allActiveOrders.filter((order) =>
    matchesLogistOrderQuery(order, query),
  );
  const cancelledOrders = allCancelledOrders.filter((order) =>
    matchesLogistOrderQuery(order, query),
  );
  const completedOrders = allCompletedOrders.filter((order) =>
    matchesLogistOrderQuery(order, query),
  );
  const workFilterCounts = getLogistWorkFilterCounts({
    pending,
    active: activeOrders,
    cancelled: cancelledOrders,
    completed: completedOrders,
  });
  const showActive = selectedFilter === "all" || selectedFilter === "active";
  const terminalSections = [
    { filter: "cancelled" as const, orders: cancelledOrders },
    { filter: "completed" as const, orders: completedOrders },
  ].filter(({ filter, orders }) =>
    selectedFilter === "all" ? orders.length > 0 : selectedFilter === filter,
  );
  useEffect(() => {
    // The list projection can lag the driver command briefly. Re-read each
    // visible pending urgent order from its canonical detail endpoint so a
    // rejection moves it to the queue without opening the waiting screen.
    if (
      config.apiMode !== "http"
      || !isActive
      || now === null
      || now - lastPendingDetailRefreshAt.current
        < PENDING_URGENT_DETAIL_REFRESH_INTERVAL_MS
    ) {
      return;
    }
    lastPendingDetailRefreshAt.current = now;

    for (const order of allPending) {
      const key = `${order.id}-${order.version ?? 1}`;
      if (pendingDetailRefreshes.current.has(key)) continue;

      pendingDetailRefreshes.current.add(key);
      void getOrder(order.id)
        .catch(() => undefined)
        .finally(() => {
          pendingDetailRefreshes.current.delete(key);
        });
    }
  }, [allPending, config.apiMode, getOrder, isActive, now]);

  useEffect(() => {
    // The backend worker is authoritative. The visible work tab sends one
    // idempotent recovery command after the deadline so a worker delay does
    // not leave a stale card until the user opens the waiting screen.
    if (now === null || !isActive) return;
    for (const order of allPending) {
      const deadline = order.assignment?.confirmationExpiresAt;
      const key = `timeout-urgent-${order.id}-${order.version ?? 1}`;
      if (
        !deadline ||
        Date.parse(deadline) > now ||
        timeoutKeys.current.has(key)
      )
        continue;
      timeoutKeys.current.add(key);
      void timeoutPendingUrgentAssignment(order.id, {
        expectedVersion: order.version ?? 1,
        idempotencyKey: key,
      }).then(
        () => reloadSilently(),
        () => {
          // Mock retries are useful for the local demo. In HTTP keep the key so
          // a rejected/replayed command cannot become a request loop; polling
          // will pick up the backend worker result on the next refresh.
          if (config.apiMode !== "http") timeoutKeys.current.delete(key);
          return reloadSilently();
        },
      );
    }
  }, [
    allPending,
    config.apiMode,
    isActive,
    now,
    reloadSilently,
    timeoutPendingUrgentAssignment,
  ]);
  return (
    <ScrollView
      contentContainerStyle={styles.workContent}
      keyboardShouldPersistTaps="handled"
    >
      <View>
        <Text style={styles.pageTitle}>У роботі</Text>
        <Text style={styles.pageSubtitle}>
          Поточні призначення та очікування водія
        </Text>
      </View>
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
              name={{
                android: "cancel",
                ios: "xmark.circle.fill",
                web: "cancel",
              }}
              size={17}
              tintColor={colors.textSecondary}
            />
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        accessibilityLabel="Фільтри роботи"
        contentContainerStyle={styles.workFiltersContent}
        horizontal
        keyboardShouldPersistTaps="handled"
        ref={filtersScrollRef}
        showsHorizontalScrollIndicator={false}
        style={styles.workFiltersScroll}
      >
        {(Object.keys(logistWorkFilterLabels) as LogistWorkFilter[]).map(
          (filter) => {
            const selected = filter === selectedFilter;
            const count = workFilterCounts[filter];
            return (
              <Pressable
                accessibilityLabel={`Фільтр ${logistWorkFilterLabels[filter]}, ${count}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                key={filter}
                onLayout={(event) => {
                  filterLayouts.current[filter] = {
                    width: event.nativeEvent.layout.width,
                    x: event.nativeEvent.layout.x,
                  };
                }}
                onPress={() => {
                  setSelectedFilter(filter);
                  const layout = filterLayouts.current[filter];
                  if (layout) {
                    filtersScrollRef.current?.scrollTo({
                      animated: true,
                      x: Math.max(0, layout.x - 12),
                    });
                  }
                }}
                style={({ pressed }) => [
                  styles.workFilter,
                  selected && styles.workFilterSelected,
                  pressed && styles.filterChipPressed,
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.workFilterText,
                    selected && styles.workFilterTextSelected,
                  ]}
                >
                  {logistWorkFilterLabels[filter]}
                </Text>
                <View
                  style={[
                    styles.workFilterCount,
                    selected && styles.workFilterCountSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.workFilterCountText,
                      selected && styles.workFilterCountTextSelected,
                    ]}
                  >
                    {count}
                  </Text>
                </View>
              </Pressable>
            );
          },
        )}
      </ScrollView>
      {showActive ? (
        <>
          {pending.length > 0 || selectedFilter !== "all" ? (
            <View style={styles.workSection}>
              <Text style={styles.sectionTitle}>
                Очікує підтвердження ({pending.length})
              </Text>
              {pending.map((order) => {
                const seconds =
                  now === null
                    ? 0
                    : getUrgentWaitingSeconds(
                        order.assignment!.confirmationExpiresAt!,
                        now,
                      );
                const countdown = formatUrgentWaitingCountdown(seconds);
                return (
                  <Pressable
                    key={order.id}
                    accessibilityLabel={`Відкрити очікування ${order.orderNumber}. Терміново. Залишилося ${countdown}`}
                    onPress={() =>
                      router.push(`/(app)/logist/orders/${order.id}/waiting`)
                    }
                    style={[styles.plannedWorkCard, styles.pendingWorkCard]}
                  >
                    <View style={styles.plannedCardContent}>
                      <View
                        style={[
                          styles.plannedCardHeader,
                          styles.pendingCardHeader,
                        ]}
                      >
                        <View
                          style={[
                            styles.plannedDocumentIcon,
                            styles.pendingDocumentIcon,
                          ]}
                        >
                          <SymbolView
                            name={{
                              android: "notifications_active",
                              ios: "bell.badge.fill",
                              web: "notifications_active",
                            }}
                            size={23}
                            tintColor={colors.danger}
                          />
                        </View>
                        <View style={styles.plannedCardTitle}>
                          <Text numberOfLines={1} style={styles.plannedNumber}>
                            {order.orderNumber}
                          </Text>
                          <Text style={styles.plannedBoard}>
                            <Text style={styles.plannedBoardStrong}>
                              {order.assignedVehicle?.boardNumber ??
                                "Борт не вказано"}
                            </Text>{" "}
                            ·{" "}
                            {order.activeVehicleShift?.driver.name ??
                              "Водій не визначений"}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.plannedStatusBadge,
                          styles.pendingStatusBadge,
                        ]}
                      >
                        <Text
                          numberOfLines={2}
                          style={[styles.plannedStatus, styles.pendingStatus]}
                        >
                          Очікує{`\n`}підтвердження
                        </Text>
                      </View>
                      <View style={styles.plannedOperationRow}>
                        <SymbolView
                          name={{
                            android: "location_on",
                            ios: "mappin",
                            web: "location_on",
                          }}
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
                          name={{
                            android: "schedule",
                            ios: "clock",
                            web: "schedule",
                          }}
                          size={18}
                          tintColor={colors.attentionAccent}
                        />
                        <Text
                          style={[styles.plannedPickup, styles.pendingPickup]}
                        >
                          Плановий час {formatTime(order.scheduledAt)}
                        </Text>
                        <View style={styles.pendingCountdownBlock}>
                          <Text style={styles.pendingCountdownLabel}>
                            До відповіді
                          </Text>
                          <Text style={styles.pendingCountdown}>
                            {countdown}
                          </Text>
                        </View>
                        <SymbolView
                          name={{
                            android: "chevron_right",
                            ios: "chevron.right",
                            web: "chevron_right",
                          }}
                          size={18}
                          tintColor={colors.textMuted}
                        />
                      </View>
                    </View>
                  </Pressable>
                );
              })}
              {pending.length === 0 && status !== "loading" ? (
                <Text style={styles.placeholderText}>
                  {query.trim()
                    ? "Нічого не знайдено. Спробуйте змінити пошуковий запит."
                    : "Наразі немає замовлень, що очікують підтвердження."}
                </Text>
              ) : null}
            </View>
          ) : null}
          {activeOrders.length > 0 || selectedFilter !== "all" ? (
            <View style={styles.workSection}>
              <Text style={styles.sectionTitle}>
                Призначені та виконуються ({activeOrders.length})
              </Text>
              {activeOrders.map((order) => {
                const stage = getLogistWorkStage(order);
                const attention = getWorkAttentionReason(order);
                const attentionPresentation = attention
                  ? getAttentionPresentation(attention)
                  : null;
                const cardIcon = getWorkCardIcon(order);
                return (
                  <Pressable
                    key={order.id}
                    accessibilityLabel={`Відкрити замовлення ${order.orderNumber}${attentionPresentation ? `. Потребує уваги: ${attentionPresentation.title}` : ""}`}
                    onPress={() =>
                      router.push(`/(app)/logist/orders/${order.id}`)
                    }
                    style={[
                      styles.plannedWorkCard,
                      order.assignment?.status === "scheduled"
                        ? styles.scheduledWorkCard
                        : styles.activeWorkCard,
                      attentionPresentation && styles.workAttentionCard,
                    ]}
                  >
                    <View style={styles.plannedCardContent}>
                      <View style={styles.plannedCardHeader}>
                        <View
                          style={[
                            styles.plannedDocumentIcon,
                            attentionPresentation &&
                              styles.attentionDocumentIcon,
                          ]}
                        >
                          <SymbolView
                            name={cardIcon}
                            size={23}
                            tintColor={
                              attentionPresentation
                                ? colors.attentionAccent
                                : colors.success
                            }
                          />
                        </View>
                        <View style={styles.plannedCardTitle}>
                          <Text numberOfLines={1} style={styles.plannedNumber}>
                            {order.orderNumber}
                          </Text>
                          <Text style={styles.plannedBoard}>
                            <Text style={styles.plannedBoardStrong}>
                              {order.assignedVehicle?.boardNumber ??
                                "Борт не вказано"}
                            </Text>{" "}
                            ·{" "}
                            {order.activeVehicleShift?.driver.name ??
                              "Немає активної зміни"}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.plannedStatusBadge,
                          attentionPresentation && styles.attentionStatusBadge,
                        ]}
                      >
                        <Text
                          numberOfLines={2}
                          style={[
                            styles.plannedStatus,
                            attentionPresentation && styles.attentionStatus,
                          ]}
                        >
                          {getWorkStatusBadgeLabel(stage)}
                        </Text>
                      </View>
                      <View style={styles.plannedOperationRow}>
                        <SymbolView
                          name={{
                            android: "location_on",
                            ios: "mappin",
                            web: "location_on",
                          }}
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
                          name={{
                            android: "schedule",
                            ios: "clock",
                            web: "schedule",
                          }}
                          size={18}
                          tintColor={
                            attentionPresentation
                              ? colors.attentionAccent
                              : colors.success
                          }
                        />
                        <Text
                          style={[
                            styles.plannedPickup,
                            attentionPresentation && styles.attentionPickup,
                          ]}
                        >
                          Плановий час {formatTime(order.scheduledAt)}
                          {order.scheduledEndAt
                            ? ` — ${formatTime(order.scheduledEndAt)}`
                            : ""}
                        </Text>
                        <SymbolView
                          name={{
                            android: "chevron_right",
                            ios: "chevron.right",
                            web: "chevron_right",
                          }}
                          size={18}
                          tintColor={colors.textMuted}
                        />
                      </View>
                    </View>
                    {attentionPresentation ? (
                      <AttentionFooter
                        message={`Потребує уваги: ${attentionPresentation.shortLabel}`}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
              {activeOrders.length === 0 && status !== "loading" ? (
                <Text style={styles.placeholderText}>
                  {query.trim()
                    ? "Нічого не знайдено. Спробуйте змінити пошуковий запит."
                    : "Наразі немає призначених або активних замовлень."}
                </Text>
              ) : null}
            </View>
          ) : null}
        </>
      ) : null}
      {terminalSections.map(({ filter, orders }) => (
        <View key={filter} style={styles.workSection}>
          <Text style={styles.sectionTitle}>
            {logistWorkFilterLabels[filter]} ({orders.length})
          </Text>
          {orders.map((order) => {
            const terminalStage = getLogistWorkStage(order);
            const terminalIcon = getWorkCardIcon(order);
            return (
              <Pressable
                accessibilityLabel={`Відкрити замовлення ${order.orderNumber}`}
                key={order.id}
                onPress={() => router.push(`/(app)/logist/orders/${order.id}`)}
                style={[
                  styles.plannedWorkCard,
                  order.status === "cancelled"
                    ? styles.cancelledWorkCard
                    : styles.completedWorkCard,
                ]}
              >
                <View style={styles.plannedCardContent}>
                  <View style={styles.plannedCardHeader}>
                    <View
                      style={[
                        styles.plannedDocumentIcon,
                        order.status === "cancelled" &&
                          styles.cancelledDocumentIcon,
                      ]}
                    >
                      <SymbolView
                        name={terminalIcon}
                        size={23}
                        tintColor={
                          order.status === "cancelled"
                            ? colors.textSecondary
                            : colors.success
                        }
                      />
                    </View>
                    <View style={styles.plannedCardTitle}>
                      <Text numberOfLines={1} style={styles.plannedNumber}>
                        {order.orderNumber}
                      </Text>
                      <Text style={styles.plannedBoard}>
                        <Text style={styles.plannedBoardStrong}>
                          {order.assignedVehicle?.boardNumber ??
                            "Борт не вказано"}
                        </Text>{" "}
                        ·{" "}
                        {order.activeVehicleShift?.driver.name ??
                          "Водій не визначений"}
                      </Text>
                    </View>
                  </View>
                  <View
                    style={[
                      styles.plannedStatusBadge,
                      order.status === "cancelled" &&
                        styles.cancelledStatusBadge,
                    ]}
                  >
                    <Text
                      style={[
                        styles.plannedStatus,
                        order.status === "cancelled" && styles.cancelledStatus,
                      ]}
                    >
                      {terminalStage}
                    </Text>
                  </View>
                  <View style={styles.plannedOperationRow}>
                    <SymbolView
                      name={{
                        android: "location_on",
                        ios: "mappin",
                        web: "location_on",
                      }}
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
                      name={{
                        android: "schedule",
                        ios: "clock",
                        web: "schedule",
                      }}
                      size={18}
                      tintColor={
                        order.status === "cancelled"
                          ? colors.textSecondary
                          : colors.success
                      }
                    />
                    <Text
                      style={[
                        styles.plannedPickup,
                        order.status === "cancelled" && styles.cancelledPickup,
                      ]}
                    >
                      Плановий час {formatTime(order.scheduledAt)}
                      {order.scheduledEndAt
                        ? ` — ${formatTime(order.scheduledEndAt)}`
                        : ""}
                    </Text>
                    <SymbolView
                      name={{
                        android: "chevron_right",
                        ios: "chevron.right",
                        web: "chevron_right",
                      }}
                      size={18}
                      tintColor={colors.textMuted}
                    />
                  </View>
                </View>
              </Pressable>
            );
          })}
          {orders.length === 0 && status !== "loading" ? (
            <Text style={styles.placeholderText}>
              {query.trim()
                ? "Нічого не знайдено. Спробуйте змінити пошуковий запит."
                : "Наразі немає замовлень у цьому розділі."}
            </Text>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}

function LogistResourcesPage() {
  const [selectedResourceTab, setSelectedResourceTab] = useState<
    "vehicles" | "drivers"
  >("vehicles");
  const resourcesPagerRef = useAnimatedRef<Animated.ScrollView>();
  const activeResourceTabIndexRef = useRef(0);
  const [isResourcePagerTransitioning, setIsResourcePagerTransitioning] =
    useState(false);
  const [resourceSegmentedWidth, setResourceSegmentedWidth] = useState(0);
  const resourcesScrollRef = useRef<ScrollView>(null);
  const resourceListOffsetRef = useRef(0);
  const resourceSectionOffsets = useRef<
    Partial<Record<LogistResourceSectionKey, number>>
  >({});
  const driverListOffsetRef = useRef(0);
  const driverSectionOffsets = useRef<
    Partial<Record<LogistDriverSectionKey, number>>
  >({});
  const { width: resourcesViewportWidth } = useWindowDimensions();
  const resourcePageWidth = Math.max(resourcesViewportWidth - 32, 1);
  const resourceTabProgress = useSharedValue(0);
  const resourceTabTransitioning = useSharedValue(false);

  const finishProgrammaticResourceTransition = useCallback(() => {
    setIsResourcePagerTransitioning(false);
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
      if (transitioning) {
        scrollTo(resourcesPagerRef, offset, 0, false);
      }
    },
    [resourcePageWidth],
  );

  const resourcePagerScrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (resourcePageWidth > 0 && !resourceTabTransitioning.value) {
        // eslint-disable-next-line react-hooks/immutability
        resourceTabProgress.value = Math.max(
          0,
          Math.min(event.contentOffset.x / resourcePageWidth, 1),
        );
      }
    },
  });
  const resourceTabIndicatorStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX:
          resourceTabProgress.value *
          Math.max((resourceSegmentedWidth - 6) / 2, 0),
      },
    ],
  }));
  const resources = useLogistResources();
  const drivers = useLogistDrivers();
  const refreshVehicleResources = resources.refresh;
  const refreshDriverResources = drivers.refresh;
  const resourceSections = getLogistResourceSections(resources.items);
  const driverSections = getLogistDriverSections(drivers.items);
  const refreshResources = useCallback(async () => {
    await Promise.all([refreshVehicleResources(), refreshDriverResources()]);
  }, [refreshDriverResources, refreshVehicleResources]);

  const scrollToResourceSection = useCallback(
    (section: LogistResourceSectionKey) => {
      const sectionOffset = resourceSectionOffsets.current[section];
      if (sectionOffset === undefined) {
        return;
      }

      resourcesScrollRef.current?.scrollTo({
        animated: true,
        x: 0,
        y: Math.max(resourceListOffsetRef.current + sectionOffset - 10, 0),
      });
    },
    [],
  );
  const scrollToDriverSection = useCallback(
    (section: LogistDriverSectionKey) => {
      const sectionOffset = driverSectionOffsets.current[section];
      if (sectionOffset === undefined) {
        return;
      }

      resourcesScrollRef.current?.scrollTo({
        animated: true,
        x: 0,
        y: Math.max(driverListOffsetRef.current + sectionOffset - 10, 0),
      });
    },
    [],
  );
  const selectResourceTab = useCallback(
    (tab: "vehicles" | "drivers") => {
      const index = tab === "vehicles" ? 0 : 1;
      if (
        index === activeResourceTabIndexRef.current ||
        resourcePageWidth <= 0
      ) {
        return;
      }

      activeResourceTabIndexRef.current = index;
      setSelectedResourceTab(tab);
      setIsResourcePagerTransitioning(true);
      // eslint-disable-next-line react-hooks/immutability
      resourceTabTransitioning.value = true;
      // eslint-disable-next-line react-hooks/immutability
      resourceTabProgress.value = withTiming(
        index,
        {
          duration: APP_PAGE_TRANSITION_DURATION_MS,
          easing: APP_PAGE_TRANSITION_EASING,
          reduceMotion: ReduceMotion.System,
        },
        (finished) => {
          if (finished) {
            resourceTabTransitioning.value = false;
            runOnJS(finishProgrammaticResourceTransition)();
          }
        },
      );
    },
    [
      finishProgrammaticResourceTransition,
      resourcePageWidth,
      resourceTabProgress,
      resourceTabTransitioning,
    ],
  );
  const finishResourcePagerScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (isResourcePagerTransitioning) {
        return;
      }

      const index =
        event.nativeEvent.contentOffset.x >= resourcePageWidth / 2 ? 1 : 0;
      activeResourceTabIndexRef.current = index;
      setSelectedResourceTab(index === 1 ? "drivers" : "vehicles");
      resourcesPagerRef.current?.scrollTo({
        animated: false,
        x: index * resourcePageWidth,
        y: 0,
      });
      // eslint-disable-next-line react-hooks/immutability
      resourceTabProgress.value = index;
    },
    [
      isResourcePagerTransitioning,
      resourcePageWidth,
      resourceTabProgress,
      resourcesPagerRef,
    ],
  );

  return (
    <ScrollView
      contentContainerStyle={styles.resourcesContent}
      ref={resourcesScrollRef}
      refreshControl={
        <RefreshControl
          onRefresh={() => void refreshResources()}
          refreshing={resources.isRefreshing || drivers.isRefreshing}
          tintColor={colors.primary}
        />
      }
    >
      <View>
        <Text style={styles.pageTitle}>Ресурси</Text>
      </View>

      <View
        accessibilityRole="tablist"
        onLayout={(event) =>
          setResourceSegmentedWidth(event.nativeEvent.layout.width)
        }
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
          style={({ pressed }) => [
            styles.resourceSegment,
            pressed && styles.resourcePressablePressed,
          ]}
        >
          <SymbolView
            fallback={<Text style={styles.resourceSegmentFallback}>▣</Text>}
            name={{
              android: "directions_car",
              ios: "car.fill",
              web: "directions_car",
            }}
            size={17}
            tintColor={
              selectedResourceTab === "vehicles"
                ? colors.primary
                : colors.textSecondary
            }
          />
          <Text
            style={[
              styles.resourceSegmentText,
              selectedResourceTab === "vehicles" &&
                styles.resourceSegmentTextSelected,
            ]}
          >
            Борти
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Водії"
          accessibilityRole="tab"
          accessibilityState={{ selected: selectedResourceTab === "drivers" }}
          onPress={() => selectResourceTab("drivers")}
          style={({ pressed }) => [
            styles.resourceSegment,
            pressed && styles.resourcePressablePressed,
          ]}
        >
          <SymbolView
            fallback={<Text style={styles.resourceSegmentFallback}>◯</Text>}
            name={{ android: "person", ios: "person", web: "person" }}
            size={17}
            tintColor={
              selectedResourceTab === "drivers"
                ? colors.primary
                : colors.textSecondary
            }
          />
          <Text
            style={[
              styles.resourceSegmentText,
              selectedResourceTab === "drivers" &&
                styles.resourceSegmentTextSelected,
            ]}
          >
            Водії
          </Text>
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
        <View style={[styles.resourcePage, { width: resourcePageWidth }]}>
          <View style={styles.resourceMetrics}>
            <ResourceMetric
              icon={{
                android: "task_alt",
                ios: "checkmark.circle",
                web: "task_alt",
              }}
              label="Вільні"
              onPress={() => scrollToResourceSection("free")}
              tone="success"
              value={resources.summary.freeVehicles}
            />
            <ResourceMetric
              icon={{
                android: "schedule",
                ios: "clock",
                web: "schedule",
              }}
              label="На зміні"
              onPress={() => scrollToResourceSection("working")}
              tone="info"
              value={resources.summary.activeShifts}
            />
            <ResourceMetric
              icon={{
                android: "build",
                ios: "wrench.and.screwdriver",
                web: "build",
              }}
              label="На ремонті"
              onPress={() => scrollToResourceSection("broken")}
              tone="danger"
              value={resources.summary.repairVehicles}
            />
          </View>

          {resources.isInitialLoading ? (
            <ResourceStateCard loading message="Завантажуємо борти…" />
          ) : null}

          {!resources.isInitialLoading && resources.items.length === 0 ? (
            <ResourceStateCard
              message="Коли борти стануть доступними, вони з’являться тут."
              title="Поки що немає даних"
            />
          ) : null}

          <View
            onLayout={(event) => {
              resourceListOffsetRef.current = event.nativeEvent.layout.y;
            }}
            style={styles.resourceVehicleList}
          >
            {resourceSections.map((section) => {
              if (section.items.length === 0) {
                return null;
              }

              const title =
                section.key === "free"
                  ? "Вільні"
                  : section.key === "working"
                    ? "Виконують замовлення"
                    : "Несправні";

              return (
                <View
                  key={section.key}
                  onLayout={(event) => {
                    resourceSectionOffsets.current[section.key] =
                      event.nativeEvent.layout.y;
                  }}
                  style={styles.resourceStatusSection}
                >
                  <View style={styles.resourceStatusSectionHeader}>
                    <Text style={styles.resourceStatusSectionTitle}>
                      {title} ({section.items.length})
                    </Text>
                    <View style={styles.resourceStatusSectionRule} />
                  </View>
                  <View style={styles.resourceStatusSectionCards}>
                    {section.items.map((item) => (
                      <LogistVehicleResourceCard
                        item={item}
                        key={item.id}
                        onPress={() =>
                          router.push(`/(app)/logist/resources/${item.id}`)
                        }
                      />
                    ))}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
        <View style={[styles.resourcePage, { width: resourcePageWidth }]}>
          <View style={styles.resourceMetrics}>
            <ResourceMetric
              icon={{
                android: "schedule",
                ios: "clock.badge.checkmark",
                web: "schedule",
              }}
              label="На зміні"
              onPress={() => scrollToDriverSection("on_shift")}
              tone="success"
              value={drivers.summary.onShift}
            />
            <ResourceMetric
              icon={{
                android: "person_off",
                ios: "person.crop.circle.badge.xmark",
                web: "person_off",
              }}
              label="Не на зміні"
              onPress={() => scrollToDriverSection("off_shift")}
              tone="info"
              value={drivers.summary.offShift}
            />
          </View>

          {drivers.isInitialLoading ? (
            <ResourceStateCard loading message="Завантажуємо водіїв…" />
          ) : null}

          {!drivers.isInitialLoading && drivers.items.length === 0 ? (
            <ResourceStateCard
              message="Коли водії стануть доступними, вони з’являться тут."
              title="Поки що немає даних"
            />
          ) : null}

          <View
            onLayout={(event) => {
              driverListOffsetRef.current = event.nativeEvent.layout.y;
            }}
            style={styles.resourceVehicleList}
          >
            {driverSections.map((section) => {
              if (section.items.length === 0) {
                return null;
              }

              const title =
                section.key === "on_shift" ? "На зміні" : "Не на зміні";

              return (
                <View
                  key={section.key}
                  onLayout={(event) => {
                    driverSectionOffsets.current[section.key] =
                      event.nativeEvent.layout.y;
                  }}
                  style={styles.resourceStatusSection}
                >
                  <View style={styles.resourceStatusSectionHeader}>
                    <Text style={styles.resourceStatusSectionTitle}>
                      {title} ({section.items.length})
                    </Text>
                    <View style={styles.resourceStatusSectionRule} />
                  </View>
                  <AdminUserList
                    entries={section.items}
                    onUserPress={(userId) =>
                      router.push(
                        `/(app)/logist/resources/drivers/${userId}`,
                      )
                    }
                  />
                </View>
              );
            })}
          </View>
        </View>
      </Animated.ScrollView>
    </ScrollView>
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

function LogistVehicleResourceCard({
  item,
  onPress,
}: {
  item: LogistVehicleResourceItem;
  onPress(): void;
}) {
  const hasActiveShift = Boolean(item.shift && item.driver);
  const accessibilityDetails = [
    item.model,
    item.vehicle.plateNumber,
    item.classLabel,
    item.operationalLabel,
    hasActiveShift ? `водій ${item.driver?.fullName}` : "активної зміни немає",
    item.currentOrder
      ? `поточне замовлення ${item.currentOrder.orderNumber}`
      : null,
  ]
    .filter(Boolean)
    .join(", ");
  const statusStyleByTone: Record<
    LogistResourceStatusTone,
    {
      badge: ViewStyle;
      dot: ViewStyle;
      text: TextStyle;
    }
  > = {
    danger: {
      badge: styles.resourceStatusBadgeDanger,
      dot: styles.resourceStatusDotDanger,
      text: styles.resourceStatusTextDanger,
    },
    info: {
      badge: styles.resourceStatusBadgeInfo,
      dot: styles.resourceStatusDotInfo,
      text: styles.resourceStatusTextInfo,
    },
    muted: {
      badge: styles.resourceStatusBadgeMuted,
      dot: styles.resourceStatusDotMuted,
      text: styles.resourceStatusTextMuted,
    },
    success: {
      badge: styles.resourceStatusBadgeSuccess,
      dot: styles.resourceStatusDotSuccess,
      text: styles.resourceStatusTextSuccess,
    },
    warning: {
      badge: styles.resourceStatusBadgeWarning,
      dot: styles.resourceStatusDotWarning,
      text: styles.resourceStatusTextWarning,
    },
  };
  const statusStyles = statusStyleByTone[item.statusTone];

  return (
    <Pressable
      accessibilityLabel={`Відкрити борт: ${accessibilityDetails}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.resourceVehicleCard,
        pressed && styles.resourcePressablePressed,
      ]}
    >
      <View style={styles.resourceVehicleTopRow}>
        <View style={styles.resourceVehicleTitleGroup}>
          <View style={[styles.resourceStatusDot, statusStyles.dot]} />
          <View style={styles.resourceVehicleTitleCopy}>
            <Text numberOfLines={1} style={styles.resourceVehicleModel}>
              {item.model}
            </Text>
            <View style={styles.resourceVehicleMetaRow}>
              <Text numberOfLines={1} style={styles.resourceVehicleNumber}>
                {item.vehicle.plateNumber}
              </Text>
              <View style={styles.resourceClassBadge}>
                <Text style={styles.resourceClassText}>{item.classLabel}</Text>
              </View>
            </View>
          </View>
        </View>
        <View style={styles.resourceVehicleStatusGroup}>
          <View style={[styles.resourceStatusBadge, statusStyles.badge]}>
            <Text
              numberOfLines={2}
              style={[styles.resourceStatusText, statusStyles.text]}
            >
              {getResourceStatusBadgeLabel(item.operationalLabel)}
            </Text>
          </View>
          <SymbolView
            fallback={<Text style={styles.resourceChevronFallback}>›</Text>}
            name={{
              android: "chevron_right",
              ios: "chevron.right",
              web: "chevron_right",
            }}
            size={18}
            tintColor={colors.textSecondary}
          />
        </View>
      </View>

      {item.isRepair ? (
        <View style={styles.resourceRepairBlock}>
          <SymbolView
            fallback={<Text style={styles.resourceRepairFallback}>⌕</Text>}
            name={{
              android: "build",
              ios: "wrench.and.screwdriver",
              web: "build",
            }}
            size={20}
            tintColor={colors.danger}
          />
          <View style={styles.resourceRepairCopy}>
            <Text style={styles.resourceRepairLabel}>Несправність</Text>
            <Text style={styles.resourceRepairText}>Потрібна діагностика</Text>
          </View>
        </View>
      ) : (
        <>
          <View style={styles.resourceInfoColumns}>
            <View style={styles.resourceInfoColumn}>
              <Text style={styles.resourceInfoLabel}>
                {hasActiveShift ? "Водій на зміні" : "Водій"}
              </Text>
              <Text numberOfLines={2} style={styles.resourceInfoValue}>
                {hasActiveShift
                  ? item.driver?.fullName
                  : "Немає активної зміни"}
              </Text>
              {item.shift ? (
                <View style={styles.resourceInfoMetaRow}>
                  <SymbolView
                    fallback={
                      <Text style={styles.resourceMetaFallback}>◷</Text>
                    }
                    name={{
                      android: "schedule",
                      ios: "clock",
                      web: "schedule",
                    }}
                    size={14}
                    tintColor={colors.textSecondary}
                  />
                  <Text style={styles.resourceInfoMeta}>
                    Початок зміни:{" "}
                    {formatLogistResourceTime(item.shift.startedAt)}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.resourceColumnDivider} />
            <View style={styles.resourceInfoColumn}>
              <Text style={styles.resourceInfoLabel}>Поточне замовлення</Text>
              <Text numberOfLines={1} style={styles.resourceInfoValue}>
                {item.currentOrder?.orderNumber ?? "Немає"}
              </Text>
              {item.currentOrder ? (
                <Text
                  numberOfLines={2}
                  style={styles.resourceCurrentOrderOperation}
                >
                  {getLogistResourceOperationLabel(item.currentOrder)}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.resourceDivider} />

          <View style={styles.resourceBottomColumns}>
            <View style={styles.resourceBottomColumn}>
              <SymbolView
                fallback={<Text style={styles.resourceMetaFallback}>▦</Text>}
                name={{
                  android: "calendar_month",
                  ios: "calendar",
                  web: "calendar_month",
                }}
                size={17}
                tintColor={colors.textSecondary}
              />
              <View style={styles.resourceBottomCopy}>
                <Text style={styles.resourceBottomLabel}>
                  Наступні
                  {item.upcomingOrders.length
                    ? ` (${item.upcomingOrders.length})`
                    : ""}
                </Text>
                <Text numberOfLines={2} style={styles.resourceBottomValue}>
                  {item.upcomingOrders.length
                    ? item.upcomingOrders
                        .slice(0, 2)
                        .map((order) =>
                          formatLogistResourceSchedule(order.scheduledAt),
                        )
                        .join(", ")
                    : "Немає"}
                </Text>
              </View>
            </View>
            <View style={styles.resourceBottomColumn}>
              <SymbolView
                fallback={<Text style={styles.resourceMetaFallback}>◷</Text>}
                name={{ android: "schedule", ios: "clock", web: "schedule" }}
                size={17}
                tintColor={colors.textSecondary}
              />
              <View style={styles.resourceBottomCopy}>
                <Text style={styles.resourceBottomLabel}>Вільне вікно</Text>
                <Text numberOfLines={2} style={styles.resourceBottomValue}>
                  {item.freeWindow}
                </Text>
              </View>
            </View>
          </View>
        </>
      )}
    </Pressable>
  );
}

function LogistAccountPage({
  isBusy,
  onSignOut,
  user,
}: {
  isBusy: boolean;
  onSignOut(): void;
  user: AuthSessionUser;
}) {
  return (
    <ScrollView contentContainerStyle={styles.accountContent}>
      <View>
        <Text style={styles.pageTitle}>Акаунт</Text>
        <Text style={styles.pageSubtitle}>Особиста інформація та вихід</Text>
      </View>

      <View style={styles.profileCard}>
        <View style={styles.profileAvatar}>
          <Text style={styles.profileAvatarText}>Л</Text>
        </View>
        <View style={styles.profileCopy}>
          <Text style={styles.profileName}>{getAuthUserDisplayName(user)}</Text>
          <Text style={styles.profileRole}>Логіст</Text>
        </View>
      </View>

      <View style={styles.accountSpacer} />
      <ActionButton loading={isBusy} onPress={onSignOut} variant="danger">
        Вийти з акаунта
      </ActionButton>
    </ScrollView>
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
    gap: 16,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 18,
  },
  searchField: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: -8,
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
  workFiltersScroll: { flexGrow: 0, marginTop: -16 },
  workFiltersContent: {
    alignItems: "center",
    gap: 7,
    paddingTop: 8,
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
    marginTop: 0,
    backgroundColor: colors.canvas,
    overflow: "hidden",
  },
  resourcePagerContent: { flexDirection: "row" },
  resourcePage: {
    flexShrink: 0,
    backgroundColor: colors.canvas,
    overflow: "hidden",
  },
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
  },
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
  accountContent: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 18,
  },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    marginTop: 22,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 19,
    backgroundColor: colors.surface,
    padding: 16,
    ...shadows.card,
  },
  profileAvatar: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
  },
  profileAvatarText: { color: colors.primary, fontSize: 21, fontWeight: "800" },
  profileCopy: { flex: 1 },
  profileName: { color: colors.text, fontSize: 17, fontWeight: "800" },
  profileRole: {
    marginTop: 4,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  accountSpacer: { flex: 1, minHeight: 32 },
});
