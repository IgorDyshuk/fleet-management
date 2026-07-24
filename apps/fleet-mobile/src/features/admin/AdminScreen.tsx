import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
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
  useAnimatedStyle,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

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
import { useAppServices } from '@/state/AppServicesProvider';

import {
  type AdminAttentionEvent,
  type AdminMetricCardModel,
  type AdminOverviewModel,
  type AdminRecentEvent,
} from './adminOverviewModel';
import { AdminCreateUserScreen } from './AdminCreateUserScreen';
import { AdminEditUserScreen } from './AdminEditUserScreen';
import { AdminUserDetailScreen } from './AdminUserDetailScreen';
import { AdminUsersScreen } from './AdminUsersScreen';
import { type AdminUsersRoleFilter } from './adminUsersModel';
import { AdminSettingsModal } from './AdminSettingsModal';
import {
  getAdminPagerIndexFromOffset,
  getAdminPagerOffset,
  getAdminPagerProgress,
} from './adminPagerModel';
import { useAdminOverview } from './useAdminOverview';

const ADMIN_TABS = [
  {
    accessibilityLabel: 'Відкрити огляд',
    fallback: '⌂',
    icon: { ios: 'house', android: 'home', web: 'home' },
    key: 'overview',
    label: 'Огляд',
  },
  {
    accessibilityLabel: 'Відкрити людей',
    fallback: '👥',
    icon: { ios: 'person.2', android: 'group', web: 'group' },
    key: 'people',
    label: 'Люди',
  },
  {
    accessibilityLabel: 'Відкрити борти',
    fallback: '▣',
    icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    key: 'vehicles',
    label: 'Борти',
  },
  {
    accessibilityLabel: 'Відкрити замовлення',
    fallback: '☑',
    icon: {
      ios: 'checklist',
      android: 'assignment_turned_in',
      web: 'assignment_turned_in',
    },
    key: 'orders',
    label: 'Замовлення',
  },
] as const satisfies readonly MobileWorkspaceTab[];

const metricAccent = {
  blue: {
    iconBackground: colors.infoSoft,
    main: colors.info,
    soft: colors.infoSofter,
  },
  green: {
    iconBackground: colors.successSoft,
    main: colors.successStrong,
    soft: colors.successSoft,
  },
  red: {
    iconBackground: colors.dangerSoft,
    main: colors.danger,
    soft: colors.dangerSoft,
  },
} as const;

const recentAccent = {
  blue: { iconBackground: colors.infoSoft, main: colors.info },
  green: { iconBackground: colors.successSoft, main: colors.success },
  orange: { iconBackground: colors.warningAccentSoft, main: colors.warningAccent },
} as const;

export function AdminScreen() {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const {
    clearError,
    currentUser,
    error: authError,
    isBusy: isAuthBusy,
    signOut,
  } = useAuth();
  const { adminOverviewService, adminUsersService } = useAppServices();
  const {
    error: overviewError,
    model: overviewModel,
    refresh: refreshOverview,
    status: overviewStatus,
  } = useAdminOverview(adminOverviewService);
  const pagerRef = useAnimatedRef<Animated.ScrollView>();
  const activeTabIndexRef = useRef(0);
  const isSigningOutRef = useRef(false);
  const detailCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const detailTransitionProgress = useSharedValue(0);
  const isPagerTabTransitioning = useSharedValue(false);
  const tabProgress = useSharedValue(0);
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [isPagerTabTransitioningInReact, setIsPagerTabTransitioningInReact] =
    useState(false);
  const [isPeopleCreateOpen, setIsPeopleCreateOpen] = useState(false);
  const [isPeopleDetailOpen, setIsPeopleDetailOpen] = useState(false);
  const [isPeopleEditOpen, setIsPeopleEditOpen] = useState(false);
  const [peopleDetailReloadKey, setPeopleDetailReloadKey] = useState(0);
  const [peopleQuery, setPeopleQuery] = useState('');
  const [peopleReloadKey, setPeopleReloadKey] = useState(0);
  const [peopleRole, setPeopleRole] = useState<AdminUsersRoleFilter>('all');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const bottomDockPadding = Math.max(insets.bottom - 8, 12);

  const updatePagerTabTransitioning = useCallback((nextValue: boolean) => {
    setIsPagerTabTransitioningInReact((current) =>
      current === nextValue ? current : nextValue,
    );
  }, []);

  const updateTabBarWidth = useCallback((nextWidth: number) => {
    setTabBarWidth((current) =>
      Math.abs(current - nextWidth) < 0.5 ? current : nextWidth,
    );
  }, []);

  const openSettings = useCallback(() => {
    clearError();
    setSettingsError(null);
    setSettingsVisible(true);
  }, [clearError]);

  const closeSettings = useCallback(() => {
    if (!isAuthBusy) {
      setSettingsVisible(false);
      setSettingsError(null);
      clearError();
    }
  }, [clearError, isAuthBusy]);

  const confirmAdminSignOut = useCallback(async () => {
    if (isAuthBusy || isSigningOutRef.current) {
      return false;
    }

    isSigningOutRef.current = true;
    setSettingsError(null);
    clearError();

    const didSignOut = await signOut({ activeShiftHandling: 'none' });

    if (didSignOut) {
      setActiveTabIndex(0);
      setSettingsVisible(false);
      router.replace('/');
      return true;
    }

    isSigningOutRef.current = false;
    setSettingsError('Не вдалося вийти з акаунта. Спробуйте ще раз.');
    return false;
  }, [clearError, isAuthBusy, signOut]);

  const openAdminUser = useCallback(
    (userId: string) => {
      if (detailCloseTimerRef.current) {
        clearTimeout(detailCloseTimerRef.current);
        detailCloseTimerRef.current = null;
      }

      setSelectedUserId(userId);
      setIsPeopleCreateOpen(false);
      setIsPeopleDetailOpen(true);
      setIsPeopleEditOpen(false);
    },
    [],
  );

  const closeAdminUser = useCallback(() => {
    setIsPeopleCreateOpen(false);
    setIsPeopleEditOpen(false);
    setIsPeopleDetailOpen(false);

    if (detailCloseTimerRef.current) {
      clearTimeout(detailCloseTimerRef.current);
    }

    detailCloseTimerRef.current = setTimeout(() => {
      setSelectedUserId(null);
      detailCloseTimerRef.current = null;
    }, APP_PAGE_TRANSITION_DURATION_MS);
  }, []);

  const openAdminUserEdit = useCallback((userId: string) => {
    if (detailCloseTimerRef.current) {
      clearTimeout(detailCloseTimerRef.current);
      detailCloseTimerRef.current = null;
    }

    setSelectedUserId(userId);
    setIsPeopleDetailOpen(true);
    setIsPeopleEditOpen(true);
  }, []);

  const closeAdminUserEdit = useCallback(() => {
    setIsPeopleEditOpen(false);
  }, []);

  const openAdminUserCreate = useCallback(() => {
    if (detailCloseTimerRef.current) {
      clearTimeout(detailCloseTimerRef.current);
      detailCloseTimerRef.current = null;
    }

    setSelectedUserId(null);
    setIsPeopleDetailOpen(false);
    setIsPeopleEditOpen(false);
    setIsPeopleCreateOpen(true);
  }, []);

  const closeAdminUserCreate = useCallback(() => {
    setIsPeopleCreateOpen(false);
  }, []);

  const refreshAdminUsers = useCallback(() => {
    setPeopleReloadKey((current) => current + 1);
  }, []);

  const refreshAdminUserDetail = useCallback(() => {
    setPeopleDetailReloadKey((current) => current + 1);
  }, []);

  const completeAdminUserEdit = useCallback(() => {
    refreshAdminUsers();
    refreshAdminUserDetail();
    setIsPeopleEditOpen(false);
  }, [refreshAdminUserDetail, refreshAdminUsers]);

  const completeAdminUserCreate = useCallback(() => {
    refreshAdminUsers();
    setIsPeopleCreateOpen(false);
  }, [refreshAdminUsers]);

  const peopleWorkspaceAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -detailTransitionProgress.value * viewportWidth },
    ],
  }));

  const pages = useMemo(
    () => [
      <OverviewPage
        error={overviewError}
        key="overview"
        model={overviewModel}
        onOpenAllEvents={() => showPlaceholder('Всі події')}
        onOpenAttentionEvent={openAttentionEvent}
        onOpenSettings={openSettings}
        onRefresh={refreshOverview}
        status={overviewStatus}
      />,
      <View key="people" style={styles.peopleViewport}>
        <Animated.View
          style={[
            styles.peoplePages,
            { width: viewportWidth * 3 },
            peopleWorkspaceAnimatedStyle,
          ]}
        >
          <View style={[styles.peoplePage, { width: viewportWidth }]}>
            <AdminUsersScreen
              bottomPadding={bottomDockPadding}
              onAddUser={openAdminUserCreate}
              onOpenSettings={openSettings}
              onQueryChange={setPeopleQuery}
              onRoleChange={setPeopleRole}
              onUserPress={openAdminUser}
              query={peopleQuery}
              reloadKey={peopleReloadKey}
              selectedRole={peopleRole}
              service={adminUsersService}
            />
          </View>
          <View style={[styles.peoplePage, { width: viewportWidth }]}>
            {isPeopleCreateOpen ? (
              <AdminCreateUserScreen
                bottomPadding={bottomDockPadding}
                onBack={closeAdminUserCreate}
                onCreated={completeAdminUserCreate}
                service={adminUsersService}
              />
            ) : selectedUserId ? (
              <AdminUserDetailScreen
                bottomPadding={bottomDockPadding}
                onBack={closeAdminUser}
                onEditUser={openAdminUserEdit}
                onUserMutated={refreshAdminUsers}
                reloadKey={peopleDetailReloadKey}
                service={adminUsersService}
                userId={selectedUserId}
              />
            ) : null}
          </View>
          <View style={[styles.peoplePage, { width: viewportWidth }]}>
            {selectedUserId ? (
              <AdminEditUserScreen
                bottomPadding={bottomDockPadding}
                onBack={closeAdminUserEdit}
                onSaved={completeAdminUserEdit}
                service={adminUsersService}
                userId={selectedUserId}
              />
            ) : null}
          </View>
        </Animated.View>
      </View>,
      <AdminPlaceholderPage
        key="vehicles"
        subtitle="Автомобілі, зміни та технічний стан"
        title="Борти"
      />,
      <AdminPlaceholderPage
        key="orders"
        subtitle="Активні, завершені та проблемні замовлення"
        title="Замовлення"
      />,
    ],
    [
      bottomDockPadding,
      adminUsersService,
      closeAdminUserCreate,
      closeAdminUser,
      closeAdminUserEdit,
      completeAdminUserCreate,
      completeAdminUserEdit,
      openAdminUser,
      openAdminUserCreate,
      openAdminUserEdit,
      openSettings,
      overviewError,
      overviewModel,
      overviewStatus,
      isPeopleCreateOpen,
      peopleDetailReloadKey,
      peopleQuery,
      peopleReloadKey,
      peopleRole,
      peopleWorkspaceAnimatedStyle,
      refreshAdminUsers,
      refreshOverview,
      selectedUserId,
      viewportWidth,
    ],
  );

  useEffect(() => {
    const nextDepth = isPeopleEditOpen
      ? 2
      : isPeopleCreateOpen || isPeopleDetailOpen
        ? 1
        : 0;

    detailTransitionProgress.value = withTiming(nextDepth, {
      duration: APP_PAGE_TRANSITION_DURATION_MS,
      easing: APP_PAGE_TRANSITION_EASING,
      reduceMotion: ReduceMotion.System,
    });
  }, [
    detailTransitionProgress,
    isPeopleCreateOpen,
    isPeopleDetailOpen,
    isPeopleEditOpen,
  ]);

  useEffect(
    () => () => {
      if (detailCloseTimerRef.current) {
        clearTimeout(detailCloseTimerRef.current);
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
      x: getAdminPagerOffset(
        activeTabIndexRef.current,
        viewportWidth,
        ADMIN_TABS.length,
      ),
      y: 0,
    });
    tabProgress.value = activeTabIndexRef.current;
  }, [pagerRef, tabProgress, viewportWidth]);

  useAnimatedReaction(
    () => ({
      isProgrammatic: isPagerTabTransitioning.value,
      offset: tabProgress.value * viewportWidth,
    }),
    ({ isProgrammatic, offset }) => {
      if (isProgrammatic) {
        scrollTo(pagerRef, offset, 0, false);
      }
    },
    [viewportWidth],
  );

  const setTabIndex = useCallback(
    (index: number) => {
      if (viewportWidth <= 0) {
        return;
      }

      const nextIndex = getAdminPagerIndexFromOffset(
        getAdminPagerOffset(index, viewportWidth, ADMIN_TABS.length),
        viewportWidth,
        ADMIN_TABS.length,
      );
      activeTabIndexRef.current = nextIndex;
      setActiveTabIndex((current) =>
        current === nextIndex ? current : nextIndex,
      );
      updatePagerTabTransitioning(true);
      // While this driver-matched transition runs, native scroll events only
      // reflect its movement and must not start a competing source of truth.
      // eslint-disable-next-line react-hooks/immutability
      isPagerTabTransitioning.value = true;
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = withTiming(nextIndex, {
        duration: APP_PAGE_TRANSITION_DURATION_MS,
        easing: APP_PAGE_TRANSITION_EASING,
        reduceMotion: ReduceMotion.System,
      }, (finished) => {
        if (!finished) {
          return;
        }

        isPagerTabTransitioning.value = false;
        runOnJS(updatePagerTabTransitioning)(false);
      });
    },
    [
      isPagerTabTransitioning,
      tabProgress,
      updatePagerTabTransitioning,
      viewportWidth,
    ],
  );

  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (viewportWidth <= 0 || isPagerTabTransitioning.value) {
        return;
      }

      // Reanimated shared value update from a UI-thread scroll handler.
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = getAdminPagerProgress(
        event.contentOffset.x,
        viewportWidth,
        ADMIN_TABS.length,
      );
    },
  });

  const handleMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (viewportWidth <= 0 || isPagerTabTransitioningInReact) {
        return;
      }

      const nextIndex = getAdminPagerIndexFromOffset(
        event.nativeEvent.contentOffset.x,
        viewportWidth,
        ADMIN_TABS.length,
      );
      activeTabIndexRef.current = nextIndex;
      setActiveTabIndex((current) =>
        current === nextIndex ? current : nextIndex,
      );
      // The derived indicator must land on the same exact page as native paging.
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = nextIndex;
    },
    [isPagerTabTransitioningInReact, tabProgress, viewportWidth],
  );

  if (!currentUser || currentUser.role !== 'admin') {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Недостатньо прав</Text>
          <Text style={styles.emptyText}>
            Адміністративна область доступна лише адміністратору.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.workspace}>
        <View style={styles.pagesViewport}>
          <Animated.ScrollView
            horizontal
            contentContainerStyle={[
              styles.pagerContent,
              { width: viewportWidth * ADMIN_TABS.length },
            ]}
            keyboardShouldPersistTaps="handled"
            onMomentumScrollEnd={handleMomentumEnd}
            onScroll={handleScroll}
            pagingEnabled
            ref={pagerRef}
            scrollEnabled={!isPagerTabTransitioningInReact}
            scrollEventThrottle={16}
            showsHorizontalScrollIndicator={false}
            style={styles.pager}
          >
            {pages.map((page, index) => (
              <View
                accessibilityElementsHidden={activeTabIndex !== index}
                importantForAccessibility={
                  activeTabIndex === index ? 'auto' : 'no-hide-descendants'
                }
                key={ADMIN_TABS[index].key}
                pointerEvents={activeTabIndex === index ? 'auto' : 'none'}
                style={[styles.page, { width: viewportWidth }]}
              >
                {ADMIN_TABS[index].key === 'people' ? (
                  page
                ) : (
                  <ScrollView
                    contentContainerStyle={[
                      styles.pageContent,
                      { paddingBottom: 18 },
                    ]}
                    keyboardShouldPersistTaps="handled"
                    refreshControl={
                      ADMIN_TABS[index].key === 'overview' ? (
                        <RefreshControl
                          onRefresh={refreshOverview}
                          refreshing={overviewStatus === 'refreshing'}
                          tintColor={colors.primary}
                        />
                      ) : undefined
                    }
                    showsVerticalScrollIndicator={false}
                    style={styles.pageScroll}
                  >
                    {page}
                  </ScrollView>
                )}
              </View>
            ))}
          </Animated.ScrollView>
        </View>

        <View
          style={[
            styles.tabBarDock,
            { paddingBottom: bottomDockPadding },
          ]}
        >
          <MobileWorkspaceTabBar
            activeIndex={activeTabIndex}
            onChange={setTabIndex}
            onLayoutWidthChange={updateTabBarWidth}
            progress={tabProgress}
            tabs={ADMIN_TABS}
            width={tabBarWidth}
          />
        </View>
      </View>
      <AdminSettingsModal
        currentUser={currentUser}
        errorMessage={settingsError ?? authError?.message ?? null}
        loading={isAuthBusy}
        onClose={closeSettings}
        onConfirmSignOut={confirmAdminSignOut}
        visible={settingsVisible}
      />
    </SafeAreaView>
  );
}

function OverviewPage({
  error,
  model,
  onOpenAllEvents,
  onOpenAttentionEvent,
  onOpenSettings,
  onRefresh,
  status,
}: {
  error: Error | null;
  model: AdminOverviewModel | null;
  onOpenAllEvents(): void;
  onOpenAttentionEvent(event: AdminAttentionEvent): void;
  onOpenSettings(): void;
  onRefresh(): void;
  status: 'error' | 'idle' | 'loading' | 'refreshing' | 'success';
}) {
  return (
    <>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text maxFontSizeMultiplier={1.15} style={styles.title}>
            Огляд
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.subtitle}>
            Поточний стан системи
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Відкрити налаштування"
          accessibilityRole="button"
          hitSlop={6}
          onPress={onOpenSettings}
          style={({ pressed }) => [
            styles.settingsButton,
            pressed && styles.pressed,
          ]}
        >
          <SymbolView
            fallback={<Text style={styles.settingsFallback}>⚙</Text>}
            name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
            size={23}
            tintColor={colors.primary}
          />
        </Pressable>
      </View>

      {!model ? (
        <OverviewStateCard error={error} onRefresh={onRefresh} status={status} />
      ) : (
        <>
          {error ? (
            <OverviewRefreshError onRefresh={onRefresh} />
          ) : null}
          <View style={styles.metricsGrid}>
        {model.metrics.map((metric) => (
          <MetricCard key={metric.label} metric={metric} />
        ))}
      </View>

      <SectionHeader
        actionLabel="Всі події"
        count={model.attentionEvents.length}
        icon="⚠"
        onPress={onOpenAllEvents}
        title="ПОТРЕБУЄ УВАГИ"
      />
          <View style={styles.listCard}>
        {model.attentionEvents.length === 0 ? (
          <Text style={styles.overviewEmptyText}>Подій, що потребують уваги, немає.</Text>
        ) : model.attentionEvents.map((event, index) => (
          <AttentionEventRow
            event={event}
            isLast={index === model.attentionEvents.length - 1}
            key={event.id}
            onPress={() => onOpenAttentionEvent(event)}
          />
        ))}
      </View>

      <SectionHeader
        actionLabel="Всі події"
        onPress={onOpenAllEvents}
        title="ОСТАННІ ПОДІЇ"
      />
          <View style={styles.listCard}>
        {model.recentEvents.length === 0 ? (
          <Text style={styles.overviewEmptyText}>Останніх подій поки немає.</Text>
        ) : model.recentEvents.map((event, index) => (
          <RecentEventRow
            event={event}
            isLast={index === model.recentEvents.length - 1}
            key={event.id}
          />
        ))}
          </View>
        </>
      )}
    </>
  );
}

function OverviewStateCard({
  error,
  onRefresh,
  status,
}: {
  error: Error | null;
  onRefresh(): void;
  status: 'error' | 'idle' | 'loading' | 'refreshing' | 'success';
}) {
  if (status === 'loading' || status === 'idle' || status === 'refreshing') {
    return (
      <View style={styles.overviewStateCard}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.overviewStateText}>Завантажуємо стан системи…</Text>
      </View>
    );
  }

  return (
    <View style={styles.overviewStateCard}>
      <Text style={styles.overviewStateTitle}>Не вдалося завантажити огляд</Text>
      <Text style={styles.overviewStateText}>
        {error?.message ?? 'Перевірте підключення та повторіть спробу.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onRefresh}
        style={({ pressed }) => [styles.overviewRetryButton, pressed && styles.pressed]}
      >
        <Text style={styles.overviewRetryText}>Оновити</Text>
      </Pressable>
    </View>
  );
}

function OverviewRefreshError({ onRefresh }: { onRefresh(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onRefresh}
      style={({ pressed }) => [styles.overviewRefreshError, pressed && styles.pressed]}
    >
      <Text style={styles.overviewRefreshErrorText}>
        Не вдалося оновити дані. Натисніть, щоб повторити.
      </Text>
    </Pressable>
  );
}

function MetricCard({ metric }: { metric: AdminMetricCardModel }) {
  const accent = metricAccent[metric.accent];

  return (
    <View style={styles.metricCard}>
      <View style={[styles.metricIcon, { backgroundColor: accent.iconBackground }]}>
        <SymbolView
          fallback={<Text style={[styles.metricFallback, { color: accent.main }]}>{metric.fallback}</Text>}
          name={metric.icon}
          size={24}
          tintColor={accent.main}
        />
      </View>
      <View style={styles.metricBody}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.metricLabel}>
          {metric.label}
        </Text>
        <View style={styles.metricValueRow}>
          <Text
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.1}
            numberOfLines={1}
            style={[styles.metricValue, { color: accent.main }]}
          >
            {metric.current}
          </Text>
          {metric.total ? (
            <Text maxFontSizeMultiplier={1.1} style={styles.metricTotal}>
              /{metric.total}
            </Text>
          ) : null}
        </View>
        <View style={styles.metricStatus}>
          <View style={[styles.statusDot, { backgroundColor: accent.main }]} />
          <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={styles.metricStatusText}>
            {metric.status}
          </Text>
        </View>
      </View>
    </View>
  );
}

function SectionHeader({
  actionLabel,
  count,
  icon,
  onPress,
  title,
}: {
  actionLabel: string;
  count?: number;
  icon?: string;
  onPress(): void;
  title: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleRow}>
        {icon ? <Text style={styles.sectionIcon}>{icon}</Text> : null}
        <Text maxFontSizeMultiplier={1.15} style={styles.sectionTitle}>
          {title}
          {typeof count === 'number' ? ` (${count})` : ''}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        hitSlop={6}
        onPress={onPress}
        style={({ pressed }) => [
          styles.sectionAction,
          pressed && styles.pressed,
        ]}
      >
        <Text style={styles.sectionActionText}>{actionLabel}</Text>
        <Text style={styles.chevronText}>›</Text>
      </Pressable>
    </View>
  );
}

function AttentionEventRow({
  event,
  isLast,
  onPress,
}: {
  event: AdminAttentionEvent;
  isLast: boolean;
  onPress(): void;
}) {
  const isDanger = event.severity === 'danger';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.eventRow,
        !isLast && styles.rowDivider,
        pressed && styles.pressed,
      ]}
    >
      <View
        style={[
          styles.attentionBadge,
          isDanger ? styles.attentionBadgeDanger : styles.attentionBadgeWarning,
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.1}
          numberOfLines={1}
          style={[
            styles.attentionBadgeText,
            isDanger
              ? styles.attentionBadgeDangerText
              : styles.attentionBadgeWarningText,
          ]}
        >
          {event.badge}
        </Text>
      </View>
      <View style={styles.eventCopy}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventTitle}>
          {event.title}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventDescription}>
          {event.description}
        </Text>
      </View>
      <Text maxFontSizeMultiplier={1.1} style={styles.eventTime}>
        {event.elapsed}
      </Text>
      <Text style={styles.eventChevron}>›</Text>
    </Pressable>
  );
}

function RecentEventRow({
  event,
  isLast,
}: {
  event: AdminRecentEvent;
  isLast: boolean;
}) {
  const accent = recentAccent[event.accent];

  return (
    <View style={[styles.recentRow, !isLast && styles.rowDivider]}>
      <View style={[styles.recentIcon, { backgroundColor: accent.iconBackground }]}>
        <SymbolView
          fallback={<Text style={[styles.recentFallback, { color: accent.main }]}>{event.fallback}</Text>}
          name={event.icon}
          size={22}
          tintColor={accent.main}
        />
      </View>
      <View style={styles.eventCopy}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventTitle}>
          {event.title}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventDescription}>
          {event.description}
        </Text>
      </View>
      <Text maxFontSizeMultiplier={1.1} style={styles.recentTime}>
        {event.time}
      </Text>
    </View>
  );
}

function AdminPlaceholderPage({
  subtitle,
  title,
}: {
  subtitle: string;
  title: string;
}) {
  return (
    <>
      <View style={styles.placeholderHeader}>
        <Text maxFontSizeMultiplier={1.15} style={styles.title}>
          {title}
        </Text>
        <Text maxFontSizeMultiplier={1.2} style={styles.subtitle}>
          {subtitle}
        </Text>
      </View>
      <View style={styles.placeholderCard}>
        <Text style={styles.placeholderTitle}>{title}</Text>
        <Text style={styles.placeholderText}>
          Робочий розділ буде заповнений після екрана «Огляд».
        </Text>
      </View>
    </>
  );
}

function openAttentionEvent(event: AdminAttentionEvent) {
  const target =
    event.targetType === 'vehicle' ? 'Картка борта' : 'Картка замовлення';
  showPlaceholder(`${target}: ${event.title}`);
}

function showPlaceholder(title: string) {
  Alert.alert(title, 'Цей перехід підключимо разом із деталями розділу.');
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, overflow: 'hidden', backgroundColor: colors.canvas },
  workspace: { flex: 1 },
  pagesViewport: { flex: 1, overflow: 'hidden' },
  pager: { flex: 1 },
  pagerContent: { flexDirection: 'row' },
  page: { height: '100%' },
  peopleViewport: { flex: 1, overflow: 'hidden' },
  peoplePages: {
    flex: 1,
    flexDirection: 'row',
  },
  peoplePage: { height: '100%' },
  pageScroll: { flex: 1 },
  pageContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 14,
  },
  headerCopy: { flex: 1 },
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
  settingsButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 15,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  settingsFallback: { color: colors.primary, fontSize: 20, fontWeight: '800' },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 22,
  },
  overviewStateCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 20,
    backgroundColor: colors.surface,
    gap: 10,
    marginTop: 22,
    padding: 20,
    ...shadows.card,
  },
  overviewStateTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  overviewStateText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  overviewRetryButton: {
    borderRadius: 12,
    backgroundColor: colors.primary,
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  overviewRetryText: { color: colors.onPrimary, fontSize: 13, fontWeight: '800' },
  overviewRefreshError: {
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 14,
    backgroundColor: colors.dangerSurface,
    marginTop: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  overviewRefreshErrorText: { color: colors.dangerStrong, fontSize: 12, fontWeight: '700' },
  overviewEmptyText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    paddingVertical: 17,
    textAlign: 'center',
  },
  metricCard: {
    flexBasis: '48%',
    flexGrow: 1,
    minHeight: 116,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 20,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
    paddingVertical: 14,
    ...shadows.card,
  },
  metricIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  metricFallback: { fontSize: 18, fontWeight: '800' },
  metricBody: { flex: 1, minWidth: 0 },
  metricLabel: {
    minHeight: 0,
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 16,
  },
  metricValueRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: 4,
  },
  metricValue: {
    fontSize: 32,
    fontWeight: '800',
    lineHeight: 36,
  },
  metricTotal: {
    marginBottom: 3,
    marginLeft: 4,
    color: colors.textSecondary,
    fontSize: 17,
    fontWeight: '700',
  },
  metricStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 7,
  },
  statusDot: { width: 8, height: 8, borderRadius: 99 },
  metricStatusText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 24,
    marginBottom: 10,
  },
  sectionTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionIcon: { color: colors.warningAccent, fontSize: 17, fontWeight: '800' },
  sectionTitle: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '800',
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  sectionActionText: {
    color: colors.info,
    fontSize: 13,
    fontWeight: '800',
  },
  chevronText: {
    color: colors.info,
    fontSize: 22,
    fontWeight: '500',
    lineHeight: 22,
  },
  listCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    ...shadows.card,
  },
  eventRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 12,
  },
  recentRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  attentionBadge: {
    width: 102,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  attentionBadgeDanger: { backgroundColor: colors.dangerSoft },
  attentionBadgeWarning: { backgroundColor: colors.warningAccentSoft },
  attentionBadgeText: { fontSize: 11, fontWeight: '800' },
  attentionBadgeDangerText: { color: colors.danger },
  attentionBadgeWarningText: { color: colors.warningAccent },
  eventCopy: { flex: 1, minWidth: 0 },
  eventTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 17,
  },
  eventDescription: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  eventTime: {
    color: colors.textSecondary,
    flexShrink: 0,
    minWidth: 38,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
  },
  eventChevron: {
    color: colors.textSecondary,
    flexShrink: 0,
    width: 12,
    fontSize: 20,
    fontWeight: '400',
    lineHeight: 20,
  },
  recentIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  recentFallback: { fontSize: 17, fontWeight: '800' },
  recentTime: {
    alignSelf: 'flex-start',
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  placeholderHeader: { marginBottom: 24 },
  placeholderCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 20,
    backgroundColor: colors.surface,
    padding: 20,
    ...shadows.card,
  },
  placeholderTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '900',
  },
  placeholderText: {
    marginTop: 8,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 20,
  },
  tabBarDock: {
    backgroundColor: 'transparent',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  pressed: { opacity: 0.78 },
  centered: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  emptyTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
  emptyText: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
});
