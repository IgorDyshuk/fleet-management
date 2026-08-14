import {
  PROJECT_TIME_ZONE,
  getAuthUserDisplayName,
  type AuthSessionUser,
  type VehicleOperationalStatus,
} from '@project-fleet/shared';
import { SymbolView } from 'expo-symbols';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  ReduceMotion,
  runOnJS,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { AttentionFooter } from '@/components/ui/AttentionFooter';
import {
  MobileWorkspaceTabBar,
  type MobileWorkspaceTab,
} from '@/components/navigation/MobileWorkspaceTabBar';
import {
  APP_PAGE_TRANSITION_DURATION_MS,
  APP_PAGE_TRANSITION_EASING,
} from '@/constants/motion';
import { colors, shadows } from '@/constants/theme';
import { useAuth } from '@/state/AuthProvider';
import { useFleet } from '@/state/FleetProvider';
import { useOrders } from '@/state/OrdersProvider';
import type { OrderListItem } from '@/services/orders/ordersModel';
import { getAttentionPresentation } from './logistAttentionModel';
import { formatUrgentWaitingCountdown, getUrgentWaitingSeconds } from './logistUrgentWaitingModel';
import { matchesLogistOrderQuery } from './logistQueueModel';

import { LogistQueuePage } from './LogistQueuePage';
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
} from './logistWorkModel';

const LOGIST_TABS = [
  {
    accessibilityLabel: 'Відкрити чергу',
    fallback: '≡',
    icon: { android: 'format_list_bulleted', ios: 'tray.full', web: 'list' },
    key: 'queue',
    label: 'Черга',
  },
  {
    accessibilityLabel: 'Відкрити замовлення у роботі',
    fallback: '✓',
    icon: { android: 'assignment', ios: 'checklist', web: 'assignment' },
    key: 'work',
    label: 'У роботі',
  },
  {
    accessibilityLabel: 'Відкрити ресурси',
    fallback: '▣',
    icon: { android: 'directions_car', ios: 'car', web: 'directions_car' },
    key: 'resources',
    label: 'Ресурси',
  },
  {
    accessibilityLabel: 'Відкрити акаунт',
    fallback: '●',
    icon: { android: 'person', ios: 'person.crop.circle', web: 'person' },
    key: 'account',
    label: 'Акаунт',
  },
] as const satisfies readonly MobileWorkspaceTab[];

const statusCopy: Record<VehicleOperationalStatus, string> = {
  ready: 'Готовий',
  sanitation: 'Обробка',
  repair: 'Ремонт',
  inactive: 'Неактивний',
};

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: PROJECT_TIME_ZONE,
  });

const getWorkCardIcon = (
  order: Pick<OrderListItem, 'assignment' | 'status' | 'tripStage'>,
) => {
  if (order.status === 'completed') {
    return { android: 'task_alt', ios: 'checkmark.circle.fill', web: 'task_alt' } as const;
  }
  if (order.status === 'cancelled') {
    return { android: 'cancel', ios: 'xmark.circle.fill', web: 'cancel' } as const;
  }
  if (order.assignment?.status === 'scheduled') {
    return { android: 'description', ios: 'doc.text', web: 'description' } as const;
  }
  if (order.status === 'assigned') {
    return { android: 'verified', ios: 'checkmark.seal.fill', web: 'verified' } as const;
  }
  if (order.tripStage === 'arrived_pickup') {
    return { android: 'location_on', ios: 'mappin.circle.fill', web: 'location_on' } as const;
  }
  if (order.tripStage === 'departed_to_destination') {
    return { android: 'near_me', ios: 'location.north.circle.fill', web: 'near_me' } as const;
  }
  return { android: 'directions_car', ios: 'car.fill', web: 'directions_car' } as const;
};

const getWorkStatusBadgeLabel = (stage: string) => {
  if (stage === 'Підтверджено водієм') return 'Підтверджено\nводієм';
  if (stage === 'Водій на місці подачі') return 'Водій на місці\nподачі';
  if (stage === 'В дорозі до призначення') return 'В дорозі до\nпризначення';
  return stage;
};

export default function LogistScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string | string[] }>();
  const requestedTabIndex = (Array.isArray(tab) ? tab[0] : tab) === 'work' ? 1 : 0;
  const initialTabIndex = requestedTabIndex;
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const { currentUser, isBusy, signOut, clearError } = useAuth();
  const pagerRef = useAnimatedRef<Animated.ScrollView>();
  const activeTabIndexRef = useRef(initialTabIndex);
  const [activeTabIndex, setActiveTabIndex] = useState(initialTabIndex);
  const [isPagerTransitioning, setIsPagerTransitioning] = useState(false);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const tabProgress = useSharedValue(0);
  const tabTransitioning = useSharedValue(false);

  const handleExit = async () => {
    clearError();
    if (await signOut({ activeShiftHandling: 'none' })) {
      router.replace('/');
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

  const changeTab = useCallback(
    (index: number) => {
      const boundedIndex = Math.max(0, Math.min(index, LOGIST_TABS.length - 1));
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
            runOnJS(setPagerTransitioning)(false);
          }
        },
      );
    },
    [setPagerTransitioning, tabProgress, tabTransitioning, viewportWidth],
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
    [isPagerTransitioning, pagerRef, tabProgress, viewportWidth],
  );

  if (!currentUser || currentUser.role !== 'logist') {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Потрібен вхід логіста</Text>
          <Text style={styles.emptyText}>
            Увійдіть до облікового запису логіста.
          </Text>
          <ActionButton onPress={() => void handleExit()}>На головну</ActionButton>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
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
                activeTabIndex === 0 ? 'auto' : 'no-hide-descendants'
              }
              pointerEvents={activeTabIndex === 0 ? 'auto' : 'none'}
              style={[styles.page, { width: viewportWidth }]}
            >
              <LogistQueuePage />
            </View>
            <View
              accessibilityElementsHidden={activeTabIndex !== 1}
              importantForAccessibility={
                activeTabIndex === 1 ? 'auto' : 'no-hide-descendants'
              }
              pointerEvents={activeTabIndex === 1 ? 'auto' : 'none'}
              style={[styles.page, { width: viewportWidth }]}
            >
              <LogistWorkPage />
            </View>
            <View
              accessibilityElementsHidden={activeTabIndex !== 2}
              importantForAccessibility={
                activeTabIndex === 2 ? 'auto' : 'no-hide-descendants'
              }
              pointerEvents={activeTabIndex === 2 ? 'auto' : 'none'}
              style={[styles.page, { width: viewportWidth }]}
            >
              <LogistResourcesPage />
            </View>
            <View
              accessibilityElementsHidden={activeTabIndex !== 3}
              importantForAccessibility={
                activeTabIndex === 3 ? 'auto' : 'no-hide-descendants'
              }
              pointerEvents={activeTabIndex === 3 ? 'auto' : 'none'}
              style={[styles.page, { width: viewportWidth }]}
            >
              <LogistAccountPage
                isBusy={isBusy}
                onSignOut={() => void handleExit()}
                user={currentUser}
              />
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

function LogistWorkPage() {
  const { ensureLoaded, orderIds, ordersById, status, timeoutPendingUrgentAssignment } = useOrders();
  const [now, setNow] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<LogistWorkFilter>('all');
  const filtersScrollRef = useRef<ScrollView>(null);
  const filterLayouts = useRef<
    Partial<Record<LogistWorkFilter, { width: number; x: number }>>
  >({});
  const timeoutKeys = useRef(new Set<string>());
  useEffect(() => {
    void ensureLoaded();
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, [ensureLoaded]);
  const allOrders = orderIds.map((id) => ordersById[id]);
  const allPending = allOrders.filter((order) =>
    isPendingUrgentWorkOrder(order) && Boolean(order.assignment?.confirmationExpiresAt),
  );
  const allActiveOrders = allOrders.filter(isAssignedWorkOrder);
  const allCancelledOrders = getLogistWorkTerminalOrders(allOrders, 'cancelled');
  const allCompletedOrders = getLogistWorkTerminalOrders(allOrders, 'completed');
  const pending = allPending.filter((order) => matchesLogistOrderQuery(order, query));
  const activeOrders = allActiveOrders.filter((order) => matchesLogistOrderQuery(order, query));
  const cancelledOrders = allCancelledOrders.filter((order) => matchesLogistOrderQuery(order, query));
  const completedOrders = allCompletedOrders.filter((order) => matchesLogistOrderQuery(order, query));
  const workFilterCounts = getLogistWorkFilterCounts({
    pending,
    active: activeOrders,
    cancelled: cancelledOrders,
    completed: completedOrders,
  });
  const showActive = selectedFilter === 'all' || selectedFilter === 'active';
  const terminalSections = ([
    { filter: 'cancelled' as const, orders: cancelledOrders },
    { filter: 'completed' as const, orders: completedOrders },
  ]).filter(({ filter, orders }) => selectedFilter === 'all'
    ? orders.length > 0
    : selectedFilter === filter);
  useEffect(() => {
    if (now === null) return;
    for (const order of allPending) {
      const deadline = order.assignment?.confirmationExpiresAt;
      const key = `timeout-urgent-${order.id}-${order.version ?? 1}`;
      if (!deadline || Date.parse(deadline) > now || timeoutKeys.current.has(key)) continue;
      timeoutKeys.current.add(key);
      void timeoutPendingUrgentAssignment(order.id, {
        expectedVersion: order.version ?? 1,
        idempotencyKey: key,
      }).catch(() => timeoutKeys.current.delete(key));
    }
  }, [allPending, now, timeoutPendingUrgentAssignment]);
  return (
    <ScrollView
      contentContainerStyle={styles.workContent}
      keyboardShouldPersistTaps="handled"
    >
      <View><Text style={styles.eyebrow}>ЛОГІСТ</Text><Text style={styles.pageTitle}>У роботі</Text><Text style={styles.pageSubtitle}>Поточні призначення та очікування водія</Text></View>
      <View style={styles.searchField}>
        <SymbolView
          fallback={<Text style={styles.searchFallback}>⌕</Text>}
          name={{ android: 'search', ios: 'magnifyingglass', web: 'search' }}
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
            onPress={() => setQuery('')}
            style={({ pressed }) => [
              styles.clearSearchButton,
              pressed && styles.filterChipPressed,
            ]}
          >
            <SymbolView
              fallback={<Text style={styles.clearSearchFallback}>×</Text>}
              name={{ android: 'cancel', ios: 'xmark.circle.fill', web: 'cancel' }}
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
        {(Object.keys(logistWorkFilterLabels) as LogistWorkFilter[]).map((filter) => {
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
                style={[styles.workFilterText, selected && styles.workFilterTextSelected]}
              >
                {logistWorkFilterLabels[filter]}
              </Text>
              <View style={[styles.workFilterCount, selected && styles.workFilterCountSelected]}>
                <Text style={[styles.workFilterCountText, selected && styles.workFilterCountTextSelected]}>
                  {count}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      {showActive ? <>
      {pending.length > 0 || selectedFilter !== 'all' ? <View style={styles.workSection}><Text style={styles.sectionTitle}>Очікує підтвердження ({pending.length})</Text>{pending.map((order) => {
        const seconds = now === null ? 0 : getUrgentWaitingSeconds(order.assignment!.confirmationExpiresAt!, now);
        const countdown = formatUrgentWaitingCountdown(seconds);
        return <Pressable key={order.id} accessibilityLabel={`Відкрити очікування ${order.orderNumber}. Терміново. Залишилося ${countdown}`} onPress={() => router.push(`/(app)/logist/orders/${order.id}/waiting`)} style={[styles.plannedWorkCard, styles.pendingWorkCard]}>
          <View style={styles.plannedCardContent}>
            <View style={[styles.plannedCardHeader, styles.pendingCardHeader]}>
              <View style={[styles.plannedDocumentIcon, styles.pendingDocumentIcon]}>
                <SymbolView name={{ android: 'notifications_active', ios: 'bell.badge.fill', web: 'notifications_active' }} size={23} tintColor={colors.danger} />
              </View>
              <View style={styles.plannedCardTitle}>
                <Text numberOfLines={1} style={styles.plannedNumber}>{order.orderNumber}</Text>
                <Text style={styles.plannedBoard}><Text style={styles.plannedBoardStrong}>{order.assignedVehicle?.boardNumber ?? 'Борт не вказано'}</Text> · {order.activeVehicleShift?.driver.name ?? 'Водій не визначений'}</Text>
              </View>
            </View>
            <View style={[styles.plannedStatusBadge, styles.pendingStatusBadge]}><Text numberOfLines={2} style={[styles.plannedStatus, styles.pendingStatus]}>Очікує{`\n`}підтвердження</Text></View>
            <View style={styles.plannedOperationRow}>
              <SymbolView name={{ android: 'location_on', ios: 'mappin', web: 'location_on' }} size={16} tintColor={colors.textMuted} />
              <Text numberOfLines={1} style={styles.plannedOperation}>{workOperationLabels[order.operationType]}</Text>
            </View>
            <View style={styles.plannedDivider} />
            <View style={styles.plannedPickupRow}>
              <SymbolView name={{ android: 'schedule', ios: 'clock', web: 'schedule' }} size={18} tintColor={colors.attentionAccent} />
              <Text style={[styles.plannedPickup, styles.pendingPickup]}>Плановий час {formatTime(order.scheduledAt)}</Text>
              <View style={styles.pendingCountdownBlock}>
                <Text style={styles.pendingCountdownLabel}>До відповіді</Text>
                <Text style={styles.pendingCountdown}>{countdown}</Text>
              </View>
              <SymbolView name={{ android: 'chevron_right', ios: 'chevron.right', web: 'chevron_right' }} size={18} tintColor={colors.textMuted} />
            </View>
          </View>
        </Pressable>;
      })}{pending.length === 0 && status !== 'loading' ? <Text style={styles.placeholderText}>{query.trim() ? 'Нічого не знайдено. Спробуйте змінити пошуковий запит.' : 'Наразі немає замовлень, що очікують підтвердження.'}</Text> : null}</View> : null}
      {activeOrders.length > 0 || selectedFilter !== 'all' ? <View style={styles.workSection}><Text style={styles.sectionTitle}>Призначені та виконуються ({activeOrders.length})</Text>{activeOrders.map((order) => {
        const stage = getLogistWorkStage(order);
        const attention = getWorkAttentionReason(order);
        const attentionPresentation = attention
          ? getAttentionPresentation(attention)
          : null;
        const cardIcon = getWorkCardIcon(order);
        return <Pressable key={order.id} accessibilityLabel={`Відкрити замовлення ${order.orderNumber}${attentionPresentation ? `. Потребує уваги: ${attentionPresentation.title}` : ''}`} onPress={() => router.push(`/(app)/logist/orders/${order.id}`)} style={[styles.plannedWorkCard, order.assignment?.status === 'scheduled' ? styles.scheduledWorkCard : styles.activeWorkCard, attentionPresentation && styles.workAttentionCard]}>
          <View style={styles.plannedCardContent}>
            <View style={styles.plannedCardHeader}>
            <View style={[styles.plannedDocumentIcon, attentionPresentation && styles.attentionDocumentIcon]}>
              <SymbolView name={cardIcon} size={23} tintColor={attentionPresentation ? colors.attentionAccent : colors.success} />
            </View>
            <View style={styles.plannedCardTitle}>
              <Text numberOfLines={1} style={styles.plannedNumber}>{order.orderNumber}</Text>
              <Text style={styles.plannedBoard}><Text style={styles.plannedBoardStrong}>{order.assignedVehicle?.boardNumber ?? 'Борт не вказано'}</Text> · {order.activeVehicleShift?.driver.name ?? 'Немає активної зміни'}</Text>
            </View>
            </View>
            <View style={[styles.plannedStatusBadge, attentionPresentation && styles.attentionStatusBadge]}><Text numberOfLines={2} style={[styles.plannedStatus, attentionPresentation && styles.attentionStatus]}>{getWorkStatusBadgeLabel(stage)}</Text></View>
            <View style={styles.plannedOperationRow}>
            <SymbolView name={{ android: 'location_on', ios: 'mappin', web: 'location_on' }} size={16} tintColor={colors.textMuted} />
            <Text numberOfLines={1} style={styles.plannedOperation}>{workOperationLabels[order.operationType]}</Text>
            </View>
            <View style={styles.plannedDivider} />
            <View style={styles.plannedPickupRow}>
            <SymbolView name={{ android: 'schedule', ios: 'clock', web: 'schedule' }} size={18} tintColor={attentionPresentation ? colors.attentionAccent : colors.success} />
            <Text style={[styles.plannedPickup, attentionPresentation && styles.attentionPickup]}>Плановий час {formatTime(order.scheduledAt)}{order.scheduledEndAt ? ` — ${formatTime(order.scheduledEndAt)}` : ''}</Text>
            <SymbolView name={{ android: 'chevron_right', ios: 'chevron.right', web: 'chevron_right' }} size={18} tintColor={colors.textMuted} />
            </View>
          </View>
          {attentionPresentation ? <AttentionFooter message={`Потребує уваги: ${attentionPresentation.shortLabel}`} /> : null}
        </Pressable>;
      })}{activeOrders.length === 0 && status !== 'loading' ? <Text style={styles.placeholderText}>{query.trim() ? 'Нічого не знайдено. Спробуйте змінити пошуковий запит.' : 'Наразі немає призначених або активних замовлень.'}</Text> : null}</View> : null}
      </> : null}
      {terminalSections.map(({ filter, orders }) => (
        <View key={filter} style={styles.workSection}>
          <Text style={styles.sectionTitle}>{logistWorkFilterLabels[filter]} ({orders.length})</Text>
          {orders.map((order) => {
            const terminalStage = getLogistWorkStage(order);
            const terminalIcon = getWorkCardIcon(order);
            return <Pressable accessibilityLabel={`Відкрити замовлення ${order.orderNumber}`} key={order.id} onPress={() => router.push(`/(app)/logist/orders/${order.id}`)} style={[styles.plannedWorkCard, order.status === 'cancelled' ? styles.cancelledWorkCard : styles.completedWorkCard]}>
              <View style={styles.plannedCardContent}>
                <View style={styles.plannedCardHeader}>
                  <View style={[styles.plannedDocumentIcon, order.status === 'cancelled' && styles.cancelledDocumentIcon]}>
                    <SymbolView name={terminalIcon} size={23} tintColor={order.status === 'cancelled' ? colors.textSecondary : colors.success} />
                  </View>
                  <View style={styles.plannedCardTitle}>
                    <Text numberOfLines={1} style={styles.plannedNumber}>{order.orderNumber}</Text>
                    <Text style={styles.plannedBoard}><Text style={styles.plannedBoardStrong}>{order.assignedVehicle?.boardNumber ?? 'Борт не вказано'}</Text> · {order.activeVehicleShift?.driver.name ?? 'Водій не визначений'}</Text>
                  </View>
                </View>
                <View style={[styles.plannedStatusBadge, order.status === 'cancelled' && styles.cancelledStatusBadge]}><Text style={[styles.plannedStatus, order.status === 'cancelled' && styles.cancelledStatus]}>{terminalStage}</Text></View>
                <View style={styles.plannedOperationRow}>
                  <SymbolView name={{ android: 'location_on', ios: 'mappin', web: 'location_on' }} size={16} tintColor={colors.textMuted} />
                  <Text numberOfLines={1} style={styles.plannedOperation}>{workOperationLabels[order.operationType]}</Text>
                </View>
                <View style={styles.plannedDivider} />
                <View style={styles.plannedPickupRow}>
                  <SymbolView name={{ android: 'schedule', ios: 'clock', web: 'schedule' }} size={18} tintColor={order.status === 'cancelled' ? colors.textSecondary : colors.success} />
                  <Text style={[styles.plannedPickup, order.status === 'cancelled' && styles.cancelledPickup]}>Плановий час {formatTime(order.scheduledAt)}{order.scheduledEndAt ? ` — ${formatTime(order.scheduledEndAt)}` : ''}</Text>
                  <SymbolView name={{ android: 'chevron_right', ios: 'chevron.right', web: 'chevron_right' }} size={18} tintColor={colors.textMuted} />
                </View>
              </View>
            </Pressable>;
          })}
          {orders.length === 0 && status !== 'loading' ? <Text style={styles.placeholderText}>{query.trim() ? 'Нічого не знайдено. Спробуйте змінити пошуковий запит.' : 'Наразі немає замовлень у цьому розділі.'}</Text> : null}
        </View>
      ))}
    </ScrollView>
  );
}

function LogistResourcesPage() {
  const {
    users,
    vehicles,
    shifts,
    isBusy,
    refresh,
    endShift,
  } = useFleet();
  const activeShifts = shifts.filter((shift) => shift.status === 'active');
  const readyVehicles = vehicles.filter(
    (vehicle) => vehicle.operationalStatus === 'ready',
  ).length;

  return (
    <ScrollView contentContainerStyle={styles.resourcesContent}>
      <View>
        <Text style={styles.eyebrow}>ЛОГІСТ</Text>
        <Text style={styles.pageTitle}>Борти та водії</Text>
        <Text style={styles.pageSubtitle}>
          Поточний стан ресурсів і активних змін
        </Text>
      </View>

      <View style={styles.metrics}>
        <Metric value={activeShifts.length} label="На зміні" />
        <Metric value={readyVehicles} label="Вільні борти" />
        <Metric
          value={vehicles.filter((vehicle) => vehicle.operationalStatus === 'repair').length}
          label="На ремонті"
        />
      </View>

      <View style={styles.sectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>Активні зміни</Text>
          <Text style={styles.sectionHint}>Водій, борт і час початку</Text>
        </View>
        <View style={styles.refreshAction}>
          <ActionButton
            loading={isBusy}
            onPress={() => void refresh()}
            variant="secondary"
          >
            Оновити
          </ActionButton>
        </View>
      </View>

      <View style={styles.vehicleList}>
        {vehicles.map((vehicle) => {
          const shift = activeShifts.find(
            (candidate) => candidate.vehicleId === vehicle.id,
          );
          const driver = users.find((user) => user.id === shift?.driverId);

          return (
            <View key={vehicle.id} style={styles.vehicleCard}>
              <View style={styles.vehicleHeader}>
                <View>
                  <Text style={styles.vehicleBoard}>{vehicle.boardNumber}</Text>
                  <Text style={styles.vehicleModel}>{vehicle.model}</Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    vehicle.operationalStatus !== 'ready' &&
                      styles.statusPillWarning,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      vehicle.operationalStatus !== 'ready' &&
                        styles.statusTextWarning,
                    ]}
                  >
                    {statusCopy[vehicle.operationalStatus]}
                  </Text>
                </View>
              </View>

              <View style={styles.divider} />

              {shift && driver ? (
                <>
                  <View style={styles.shiftRow}>
                    <View>
                      <Text style={styles.metaLabel}>Водій на зміні</Text>
                      <Text style={styles.driverName}>{driver.fullName}</Text>
                    </View>
                    <View style={styles.timeBlock}>
                      <Text style={styles.metaLabel}>З</Text>
                      <Text style={styles.timeValue}>
                        {formatTime(shift.startedAt)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.forceAction}>
                    <ActionButton
                      loading={isBusy}
                      onPress={() => void endShift(shift.id)}
                      variant="danger"
                    >
                      Примусово завершити зміну
                    </ActionButton>
                  </View>
                </>
              ) : (
                <View style={styles.noShiftRow}>
                  <View style={styles.offlineDot} />
                  <Text style={styles.noShiftText}>Активної зміни немає</Text>
                </View>
              )}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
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
        <Text style={styles.eyebrow}>ЛОГІСТ</Text>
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
  safeArea: { flex: 1, overflow: 'hidden', backgroundColor: colors.canvas },
  workspace: { flex: 1 },
  pagesViewport: { flex: 1, overflow: 'hidden' },
  pager: { flex: 1 },
  pagerContent: { flexDirection: 'row' },
  page: { height: '100%' },
  tabBarDock: {
    backgroundColor: colors.canvas,
    paddingHorizontal: 12,
    paddingTop: 7,
  },
  centered: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: '800' },
  emptyText: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
  placeholderPage: { flex: 1, justifyContent: 'center', padding: 20 },
  placeholderCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 21,
    backgroundColor: colors.surface,
    padding: 28,
    ...shadows.card,
  },
  placeholderIcon: { color: colors.primary, fontSize: 27, fontWeight: '800' },
  placeholderTitle: { marginTop: 10, color: colors.text, fontSize: 20, fontWeight: '800' },
  placeholderText: {
    marginTop: 7,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  workContent: { gap: 16, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 18 },
  searchField: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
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
  filterChipPressed: { opacity: 0.78 },
  clearSearchFallback: {
    color: colors.textSecondary,
    fontSize: 18,
    fontWeight: '800',
  },
  workFiltersScroll: { flexGrow: 0, marginTop: -16 },
  workFiltersContent: {
    alignItems: 'center',
    gap: 7,
    paddingTop: 8,
    paddingBottom: 1,
    paddingHorizontal: 1,
  },
  workFilter: {
    alignSelf: 'flex-start',
    flexShrink: 0,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    paddingHorizontal: 11,
  },
  workFilterSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  workFilterText: { color: colors.textSecondary, fontSize: 10, fontWeight: '800', flexShrink: 0 },
  workFilterTextSelected: { color: colors.onPrimary },
  workFilterCount: {
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 5,
  },
  workFilterCountSelected: { backgroundColor: colors.primaryElevated },
  workFilterCountText: { color: colors.textMuted, fontSize: 9, fontWeight: '800' },
  workFilterCountTextSelected: { color: colors.onPrimary },
  workSection: { gap: 10 },
  workCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  pendingNumber: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  pendingBoard: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', marginTop: 5 },
  workStatus: { color: colors.successStrong, fontSize: 11, fontWeight: '800', textAlign: 'right' },
  workOperation: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 7 },
  plannedWorkCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 19, borderWidth: 1, overflow: 'hidden', ...shadows.card },
  plannedCardContent: { padding: 10 },
  plannedCardHeader: { alignItems: 'center', flexDirection: 'row', gap: 10, paddingRight: 84 },
  pendingCardHeader: { paddingRight: 116 },
  plannedDocumentIcon: { alignItems: 'center', backgroundColor: colors.successSoft, borderRadius: 14, height: 42, justifyContent: 'center', width: 42 },
  attentionDocumentIcon: { backgroundColor: colors.attentionAccentSoft },
  plannedCardTitle: { flex: 1, gap: 3, minWidth: 0 },
  plannedNumber: { color: colors.text, fontSize: 16, fontWeight: '800' },
  plannedBoard: { color: colors.textSecondary, fontSize: 12, fontWeight: '500', lineHeight: 16 },
  plannedBoardStrong: { color: colors.textSecondary, fontWeight: '800' },
  plannedStatusBadge: { alignItems: 'center', alignSelf: 'flex-start', backgroundColor: colors.successSoft, borderRadius: 10, flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingVertical: 5, position: 'absolute', right: 14, top: 14 },
  plannedStatus: { color: colors.success, fontSize: 9, fontWeight: '800', lineHeight: 11, textAlign: 'center' },
  attentionStatusBadge: { backgroundColor: colors.attentionAccentSoft },
  attentionStatus: { color: colors.attentionAccent },
  plannedOperationRow: { alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 12 },
  plannedOperation: { color: colors.textMuted, flex: 1, fontSize: 11, fontWeight: '700' },
  plannedDivider: { backgroundColor: colors.borderSubtle, height: 1, marginVertical: 11 },
  plannedPickupRow: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  plannedPickup: { color: colors.success, flex: 1, fontSize: 14, fontWeight: '800' },
  attentionPickup: { color: colors.attentionAccent },
  pendingWorkCard: { borderColor: colors.danger },
  pendingDocumentIcon: { alignSelf: 'flex-start', backgroundColor: colors.dangerSoft },
  pendingStatusBadge: { backgroundColor: colors.dangerSoft },
  pendingStatus: { color: colors.dangerStrong },
  pendingPickup: { color: colors.attentionAccent, fontSize: 13 },
  pendingCountdownBlock: { alignItems: 'flex-end' },
  pendingCountdownLabel: { color: colors.textMuted, fontSize: 8, fontWeight: '700', lineHeight: 10 },
  pendingCountdown: { color: colors.danger, fontSize: 14, fontWeight: '800', lineHeight: 16 },
  confirmedCard: { backgroundColor: colors.surface, borderColor: colors.success, borderRadius: 16, borderWidth: 1, padding: 10, ...shadows.card },
  confirmedStage: { color: colors.successStrong, fontSize: 12, fontWeight: '800', marginTop: 8 },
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
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 22,
  },
  eyebrow: { color: colors.textSecondary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  pageTitle: { marginTop: 3, color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.4 },
  pageSubtitle: { marginTop: 4, color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  metrics: { marginTop: 22, flexDirection: 'row', gap: 8 },
  metricCard: {
    flex: 1,
    minHeight: 84,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surface,
    padding: 13,
    ...shadows.card,
  },
  metricValue: { color: colors.primary, fontSize: 24, fontWeight: '800' },
  metricLabel: { marginTop: 4, color: colors.textMuted, fontSize: 10, lineHeight: 14 },
  sectionHeader: {
    marginTop: 26,
    marginBottom: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  sectionHint: { marginTop: 3, color: colors.textMuted, fontSize: 12 },
  refreshAction: { width: 104 },
  vehicleList: { gap: 12 },
  vehicleCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 19,
    backgroundColor: colors.surface,
    padding: 17,
    ...shadows.card,
  },
  vehicleHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  vehicleBoard: { color: colors.text, fontSize: 19, fontWeight: '800' },
  vehicleModel: { marginTop: 3, color: colors.textMuted, fontSize: 12 },
  statusPill: { borderRadius: 99, backgroundColor: colors.successSoft, paddingHorizontal: 10, paddingVertical: 6 },
  statusPillWarning: { backgroundColor: colors.dangerSoft },
  statusText: { color: colors.success, fontSize: 10, fontWeight: '800' },
  statusTextWarning: { color: colors.danger },
  divider: { marginVertical: 15, height: 1, backgroundColor: colors.divider },
  shiftRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  metaLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  driverName: { marginTop: 4, color: colors.text, fontSize: 15, fontWeight: '800' },
  timeBlock: { alignItems: 'flex-end' },
  timeValue: { marginTop: 4, color: colors.text, fontSize: 14, fontWeight: '700' },
  forceAction: { marginTop: 16 },
  noShiftRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  offlineDot: { width: 8, height: 8, borderRadius: 99, backgroundColor: colors.borderInteractive },
  noShiftText: { color: colors.textMuted, fontSize: 13 },
  accountContent: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 18 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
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
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
  },
  profileAvatarText: { color: colors.primary, fontSize: 21, fontWeight: '800' },
  profileCopy: { flex: 1 },
  profileName: { color: colors.text, fontSize: 17, fontWeight: '800' },
  profileRole: { marginTop: 4, color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  accountSpacer: { flex: 1, minHeight: 32 },
});
