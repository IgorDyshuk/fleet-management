import {
  PROJECT_TIME_ZONE,
  getAuthUserDisplayName,
  type AuthSessionUser,
  type VehicleOperationalStatus,
} from '@project-fleet/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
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
import {
  getAttentionPresentation,
  getPrimarySynchronizedAttentionReason,
} from './logistAttentionModel';
import { formatUrgentWaitingCountdown, getUrgentWaitingSeconds } from './logistUrgentWaitingModel';

import { LogistQueuePage } from './LogistQueuePage';
import {
  getLogistWorkStage,
  getLogistWorkTerminalOrders,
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
  const [selectedFilter, setSelectedFilter] = useState<LogistWorkFilter>('active');
  const timeoutKeys = useRef(new Set<string>());
  useEffect(() => {
    void ensureLoaded();
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, [ensureLoaded]);
  const allOrders = orderIds.map((id) => ordersById[id]);
  const pending = allOrders.filter((order) =>
    isPendingUrgentWorkOrder(order) && Boolean(order.assignment?.confirmationExpiresAt),
  );
  const activeOrders = allOrders.filter(isAssignedWorkOrder);
  const terminalOrders = selectedFilter === 'active'
    ? []
    : getLogistWorkTerminalOrders(allOrders, selectedFilter);
  useEffect(() => {
    if (now === null) return;
    for (const order of pending) {
      const deadline = order.assignment?.confirmationExpiresAt;
      const key = `timeout-urgent-${order.id}-${order.version ?? 1}`;
      if (!deadline || Date.parse(deadline) > now || timeoutKeys.current.has(key)) continue;
      timeoutKeys.current.add(key);
      void timeoutPendingUrgentAssignment(order.id, {
        expectedVersion: order.version ?? 1,
        idempotencyKey: key,
      }).catch(() => timeoutKeys.current.delete(key));
    }
  }, [now, pending, timeoutPendingUrgentAssignment]);
  return (
    <ScrollView contentContainerStyle={styles.workContent}>
      <View><Text style={styles.eyebrow}>ЛОГІСТ</Text><Text style={styles.pageTitle}>У роботі</Text><Text style={styles.pageSubtitle}>Поточні призначення та очікування водія</Text></View>
      <View accessibilityRole="tablist" style={styles.workFilters}>{(Object.keys(logistWorkFilterLabels) as LogistWorkFilter[]).map((filter) => {
        const selected = filter === selectedFilter;
        return <Pressable accessibilityRole="tab" accessibilityState={{ selected }} key={filter} onPress={() => setSelectedFilter(filter)} style={[styles.workFilter, selected && styles.workFilterSelected]}><Text style={[styles.workFilterText, selected && styles.workFilterTextSelected]}>{logistWorkFilterLabels[filter]}</Text></Pressable>;
      })}</View>
      {selectedFilter === 'active' ? <>
      <View style={styles.workSection}><Text style={styles.sectionTitle}>Очікує підтвердження ({pending.length})</Text>{pending.map((order) => {
        const seconds = now === null ? 0 : getUrgentWaitingSeconds(order.assignment!.confirmationExpiresAt!, now);
        return <Pressable key={order.id} accessibilityLabel={`Відкрити очікування ${order.orderNumber}`} onPress={() => router.push(`/(app)/logist/orders/${order.id}/waiting`)} style={styles.pendingCard}><View style={styles.workCardHeader}><Text style={styles.pendingNumber}>{order.orderNumber}</Text><Text style={styles.workPriority}>Терміново</Text></View><Text style={styles.pendingBoard}>{order.assignedVehicle?.boardNumber ?? 'Борт не вказано'} · {order.activeVehicleShift?.driver.name ?? 'Водій не визначений'}</Text><Text style={styles.workOperation}>{workOperationLabels[order.operationType]}</Text><Text style={styles.pendingTime}>Подача {formatTime(order.scheduledAt)} · {formatUrgentWaitingCountdown(seconds)}</Text></Pressable>;
      })}{pending.length === 0 && status !== 'loading' ? <Text style={styles.placeholderText}>Наразі немає замовлень, що очікують підтвердження.</Text> : null}</View>
      <View style={styles.workSection}><Text style={styles.sectionTitle}>Призначені та виконуються ({activeOrders.length})</Text>{activeOrders.map((order) => {
        const stage = getLogistWorkStage(order);
        const attention = getPrimarySynchronizedAttentionReason(order);
        const attentionPresentation = attention
          ? getAttentionPresentation(attention)
          : null;
        return <Pressable key={order.id} accessibilityLabel={`Відкрити замовлення ${order.orderNumber}${attentionPresentation ? `. Потребує уваги: ${attentionPresentation.title}` : ''}`} onPress={() => router.push(`/(app)/logist/orders/${order.id}`)} style={[styles.confirmedCard, attentionPresentation && styles.workAttentionCard]}><View style={styles.workCardHeader}><Text style={styles.pendingNumber}>{order.orderNumber}</Text><Text style={[styles.workStatus, attentionPresentation && styles.workAttention]}>{stage}</Text></View><Text style={styles.pendingBoard}>{order.assignedVehicle?.boardNumber ?? 'Борт не вказано'} · {order.activeVehicleShift?.driver.name ?? 'Немає активної зміни'}</Text><Text style={styles.workOperation}>{workOperationLabels[order.operationType]}</Text><Text style={styles.confirmedStage}>Подача {formatTime(order.scheduledAt)}{order.scheduledEndAt ? ` — ${formatTime(order.scheduledEndAt)}` : ''}</Text>{attentionPresentation ? <Text style={styles.workAttention}>Потребує уваги: {attentionPresentation.shortLabel}</Text> : null}{order.financialPlan ? <Text style={styles.workFinancial}>Виплата виконавцю {Math.round(order.financialPlan.plannedExecutorPaymentMinor / 100).toLocaleString('uk-UA')} грн · залишок компанії {order.financialPlan.companyRemainderMinor == null ? '—' : `${Math.round(order.financialPlan.companyRemainderMinor / 100).toLocaleString('uk-UA')} грн`}</Text> : null}</Pressable>;
      })}{activeOrders.length === 0 && status !== 'loading' ? <Text style={styles.placeholderText}>Наразі немає призначених або активних замовлень.</Text> : null}</View>
      </> : <View style={styles.workSection}><Text style={styles.sectionTitle}>{logistWorkFilterLabels[selectedFilter]} ({terminalOrders.length})</Text>{terminalOrders.map((order) => <Pressable accessibilityLabel={`Відкрити замовлення ${order.orderNumber}`} key={order.id} onPress={() => router.push(`/(app)/logist/orders/${order.id}`)} style={[styles.confirmedCard, order.status === 'cancelled' && styles.cancelledWorkCard]}><View style={styles.workCardHeader}><Text style={styles.pendingNumber}>{order.orderNumber}</Text><Text style={[styles.workStatus, order.status === 'cancelled' && styles.cancelledWorkStatus]}>{getLogistWorkStage(order)}</Text></View><Text style={styles.pendingBoard}>{order.assignedVehicle?.boardNumber ?? 'Борт не вказано'} · {order.activeVehicleShift?.driver.name ?? 'Водій не визначений'}</Text><Text style={styles.workOperation}>{workOperationLabels[order.operationType]}</Text><Text style={[styles.confirmedStage, order.status === 'cancelled' && styles.cancelledWorkStatus]}>Подача {formatTime(order.scheduledAt)}</Text></Pressable>)}{terminalOrders.length === 0 && status !== 'loading' ? <Text style={styles.placeholderText}>Наразі немає замовлень у цьому розділі.</Text> : null}</View>}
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
  workContent: { gap: 22, padding: 18 },
  workFilters: { flexDirection: 'row', gap: 8 },
  workFilter: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 10, borderWidth: 1, flex: 1, justifyContent: 'center', minHeight: 38, paddingHorizontal: 8 },
  workFilterSelected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  workFilterText: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
  workFilterTextSelected: { color: colors.primary },
  workSection: { gap: 10 },
  pendingCard: { backgroundColor: colors.surface, borderColor: colors.warningAccent, borderRadius: 16, borderWidth: 1, padding: 15, ...shadows.card },
  workCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  pendingNumber: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  pendingBoard: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', marginTop: 5 },
  workPriority: { color: colors.danger, fontSize: 11, fontWeight: '800' },
  workStatus: { color: colors.successStrong, fontSize: 11, fontWeight: '800', textAlign: 'right' },
  workOperation: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 7 },
  pendingTime: { color: colors.attentionAccent, fontSize: 12, fontWeight: '800', marginTop: 8 },
  confirmedCard: { backgroundColor: colors.surface, borderColor: colors.success, borderRadius: 16, borderWidth: 1, padding: 15, ...shadows.card },
  confirmedStage: { color: colors.successStrong, fontSize: 12, fontWeight: '800', marginTop: 8 },
  cancelledWorkCard: { borderColor: colors.borderInteractive },
  cancelledWorkStatus: { color: colors.textSecondary },
  workAttentionCard: { borderColor: colors.attentionAccent },
  workAttention: { color: colors.attentionAccent, fontSize: 12, fontWeight: '800', marginTop: 8 },
  workFinancial: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', lineHeight: 16, marginTop: 8 },
  resourcesContent: {
    paddingHorizontal: 16,
    paddingTop: 18,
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
  accountContent: { flexGrow: 1, padding: 18 },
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
