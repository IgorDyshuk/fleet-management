import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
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
import { AdminAttentionEventDetailModal } from './AdminAttentionEventDetailModal';
import { AdminAttentionEventRow } from './AdminAttentionEventRow';
import {
  AdminOverviewRefreshError,
  AdminOverviewStateCard,
} from './AdminOverviewFeedback';
import { AdminRecentEventRow } from './AdminRecentEventRow';
import { AdminCreateVehicleScreen } from './AdminCreateVehicleScreen';
import { AdminEditVehicleScreen } from './AdminEditVehicleScreen';
import { AdminCreateUserScreen } from './AdminCreateUserScreen';
import { AdminEditUserScreen } from './AdminEditUserScreen';
import { AdminUserDetailScreen } from './AdminUserDetailScreen';
import { AdminVehicleDetailScreen } from './AdminVehicleDetailScreen';
import { AdminUsersScreen } from './AdminUsersScreen';
import { AdminVehiclesScreen } from './AdminVehiclesScreen';
import { DispatcherOrdersList } from '@/features/dispatcher/DispatcherScreen';
import {
  type AdminUsersPeopleFilter,
} from './adminUsersModel';
import { type VehicleDto } from './adminVehiclesModel';
import {
  getAdminPeoplePageDepth,
  getAdminPagerIndexFromOffset,
  getAdminPagerOffset,
  getAdminPagerProgress,
} from './adminPagerModel';
import {
  getOverviewAttentionEvents,
  getOverviewRecentEvents,
} from './adminOverviewSelectors';
import { AdminReturnRefreshTracker } from './AdminReturnRefreshTracker';
import { ReadViewActivityContext } from '@/state/ReadViewActivity';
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
      ios: 'list.bullet.rectangle',
      android: 'assignment',
      web: 'assignment',
    },
    key: 'orders',
    label: 'Замовлення',
  },
] as const satisfies readonly MobileWorkspaceTab[];

const ADMIN_PEOPLE_TAB_INDEX = ADMIN_TABS.findIndex(
  (tab) => tab.key === 'people',
);
const ADMIN_VEHICLES_TAB_INDEX = ADMIN_TABS.findIndex(
  (tab) => tab.key === 'vehicles',
);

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

export function AdminScreen() {
  const insets = useSafeAreaInsets();
  const { openVehicleId } = useLocalSearchParams<{
    openVehicleId?: string | string[];
  }>();
  const { width: viewportWidth } = useWindowDimensions();
  const { currentUser } = useAuth();
  const {
    realtime,
    adminOverviewService,
    adminUsersService,
    adminVehiclesService,
    resourceOrderHistoryService,
  } = useAppServices();
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const {
    error: overviewError,
    model: overviewModel,
    refresh: refreshOverview,
    refreshInBackground: refreshOverviewInBackground,
    status: overviewStatus,
  } = useAdminOverview(adminOverviewService, true, activeTabIndex === 0);
  const pagerRef = useAnimatedRef<Animated.ScrollView>();
  const overviewScrollRef = useRef<ScrollView>(null);
  const activeTabIndexRef = useRef(0);
  const allEventsOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const isOpeningAllEventsRef = useRef(false);
  const attentionEventsOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const isOpeningAttentionEventsRef = useRef(false);
  const hasReceivedInitialFocusRef = useRef(false);
  const routeVehicleOpenRef = useRef<string | null>(null);
  const detailCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const vehicleDetailCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const pagerTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const detailTransitionProgress = useSharedValue(0);
  const vehicleDetailTransitionProgress = useSharedValue(0);
  const isPagerTabTransitioning = useSharedValue(false);
  const tabProgress = useSharedValue(0);
  const [attentionVehicleAfterModalClose, setAttentionVehicleAfterModalClose] =
    useState<string | null>(null);
  const [isPagerTabTransitioningInReact, setIsPagerTabTransitioningInReact] =
    useState(false);
  const [isPeopleCreateOpen, setIsPeopleCreateOpen] = useState(false);
  const [isPeopleDetailOpen, setIsPeopleDetailOpen] = useState(false);
  const [isPeopleEditOpen, setIsPeopleEditOpen] = useState(false);
  const [peopleDetailReloadKey, setPeopleDetailReloadKey] = useState(0);
  const [peopleQuery, setPeopleQuery] = useState('');
  const [peopleReloadKey, setPeopleReloadKey] = useState(0);
  const [peopleFilter, setPeopleFilter] =
    useState<AdminUsersPeopleFilter>('all');
  const [selectedAttentionEvent, setSelectedAttentionEvent] =
    useState<AdminAttentionEvent | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userDetailReturnTarget, setUserDetailReturnTarget] = useState<
    'vehicle-detail' | null
  >(null);
  const [isVehicleCreateOpen, setIsVehicleCreateOpen] = useState(false);
  const [isVehicleDetailOpen, setIsVehicleDetailOpen] = useState(false);
  const [isVehicleEditOpen, setIsVehicleEditOpen] = useState(false);
  const [vehicleDetailReloadKey, setVehicleDetailReloadKey] = useState(0);
  const [vehicleQuery, setVehicleQuery] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const [vehiclesReloadKey, setVehiclesReloadKey] = useState(0);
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

  const resetOverviewScrollPosition = useCallback(() => {
    overviewScrollRef.current?.scrollTo({ animated: false, y: 0 });
  }, []);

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
      if (nextIndex === 0) {
        resetOverviewScrollPosition();
      }
      updatePagerTabTransitioning(true);
      // eslint-disable-next-line react-hooks/immutability
      isPagerTabTransitioning.value = true;
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = withTiming(nextIndex, {
        duration: APP_PAGE_TRANSITION_DURATION_MS,
        easing: APP_PAGE_TRANSITION_EASING,
        reduceMotion: ReduceMotion.System,
      });
      if (pagerTransitionTimerRef.current) {
        clearTimeout(pagerTransitionTimerRef.current);
      }
      // Do not use a Reanimated completion callback to return to JS here.
      // react-native-worklets can abort iOS/Hermes while restoring that JS
      // callback, especially after a fast refresh or a screen transition.
      pagerTransitionTimerRef.current = setTimeout(() => {
        pagerTransitionTimerRef.current = null;
        isPagerTabTransitioning.value = false;
        updatePagerTabTransitioning(false);
      }, APP_PAGE_TRANSITION_DURATION_MS + 32);
    },
    [
      isPagerTabTransitioning,
      resetOverviewScrollPosition,
      tabProgress,
      updatePagerTabTransitioning,
      viewportWidth,
    ],
  );

  const openAdminAccount = useCallback(() => {
    router.push('/(app)/admin/account');
  }, []);

  const openAdminOrder = useCallback((orderId: string) => {
    router.push(`/(app)/admin/orders/${orderId}`);
  }, []);

  const openAllEvents = useCallback(() => {
    if (isOpeningAllEventsRef.current) {
      return;
    }

    isOpeningAllEventsRef.current = true;
    router.push('/(app)/admin/events');

    if (allEventsOpenTimerRef.current) {
      clearTimeout(allEventsOpenTimerRef.current);
    }

    allEventsOpenTimerRef.current = setTimeout(() => {
      isOpeningAllEventsRef.current = false;
      allEventsOpenTimerRef.current = null;
    }, APP_PAGE_TRANSITION_DURATION_MS);
  }, []);

  const openAllAttentionEvents = useCallback(() => {
    if (isOpeningAttentionEventsRef.current) {
      return;
    }

    isOpeningAttentionEventsRef.current = true;
    router.push('/(app)/admin/attention-events');

    if (attentionEventsOpenTimerRef.current) {
      clearTimeout(attentionEventsOpenTimerRef.current);
    }

    attentionEventsOpenTimerRef.current = setTimeout(() => {
      isOpeningAttentionEventsRef.current = false;
      attentionEventsOpenTimerRef.current = null;
    }, APP_PAGE_TRANSITION_DURATION_MS);
  }, []);

  const openAttentionEvent = useCallback((event: AdminAttentionEvent) => {
    setSelectedAttentionEvent(event);
  }, []);

  const closeAttentionEventModal = useCallback(() => {
    setSelectedAttentionEvent(null);
  }, []);

  const openAttentionVehicleFromModal = useCallback((vehicleId: string) => {
    setAttentionVehicleAfterModalClose(vehicleId);
    setSelectedAttentionEvent(null);
  }, []);

  const openAdminUser = useCallback(
    (userId: string) => {
      router.push(`/(app)/admin/people/${userId}`);
    },
    [],
  );

  const closeAdminUser = useCallback(() => {
    setIsPeopleCreateOpen(false);
    setIsPeopleEditOpen(false);
    setIsPeopleDetailOpen(false);
    setUserDetailReturnTarget(null);

    if (userDetailReturnTarget === 'vehicle-detail') {
      setTabIndex(ADMIN_VEHICLES_TAB_INDEX);
    }

    if (detailCloseTimerRef.current) {
      clearTimeout(detailCloseTimerRef.current);
    }

    detailCloseTimerRef.current = setTimeout(() => {
      setSelectedUserId(null);
      detailCloseTimerRef.current = null;
    }, APP_PAGE_TRANSITION_DURATION_MS);
  }, [setTabIndex, userDetailReturnTarget]);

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
    Keyboard.dismiss();
    setIsPeopleEditOpen(false);
  }, []);

  const openAdminUserCreate = useCallback(() => {
    router.push('/(app)/admin/people/create');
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
    Keyboard.dismiss();
    setIsPeopleEditOpen(false);
    refreshAdminUsers();
    refreshAdminUserDetail();
  }, [refreshAdminUserDetail, refreshAdminUsers]);

  const completeAdminUserCreate = useCallback(() => {
    refreshAdminUsers();
    setIsPeopleCreateOpen(false);
  }, [refreshAdminUsers]);

  const openAssignedDriverFromVehicle = useCallback(
    (userId: string) => {
      const nextUserId = userId.trim();
      if (!nextUserId) {
        return;
      }

      if (detailCloseTimerRef.current) {
        clearTimeout(detailCloseTimerRef.current);
        detailCloseTimerRef.current = null;
      }

      setSelectedUserId(nextUserId);
      setUserDetailReturnTarget('vehicle-detail');
      setIsPeopleCreateOpen(false);
      setIsPeopleDetailOpen(true);
      setIsPeopleEditOpen(false);
      setTabIndex(ADMIN_PEOPLE_TAB_INDEX);
    },
    [setTabIndex],
  );

  const openAdminVehicle = useCallback(
    (vehicleId: string) => {
      router.push(`/(app)/admin/vehicles/${vehicleId}`);
    },
    [],
  );

  const openAdminRecentEvent = useCallback(
    (event: AdminRecentEvent) => {
      if (!event.targetId || !event.targetType) {
        return;
      }

      if (event.targetType === 'order') {
        router.push(`/(app)/admin/orders/${event.targetId}`);
        return;
      }

      if (event.targetType === 'vehicle') {
        openAdminVehicle(event.targetId);
        return;
      }

      openAdminUser(event.targetId);
    },
    [openAdminUser, openAdminVehicle],
  );

  const finishAttentionEventModalClose = useCallback(() => {
    if (!attentionVehicleAfterModalClose) {
      return;
    }

    const vehicleId = attentionVehicleAfterModalClose;
    setAttentionVehicleAfterModalClose(null);
    openAdminVehicle(vehicleId);
  }, [attentionVehicleAfterModalClose, openAdminVehicle]);

  useEffect(() => {
    const vehicleId = Array.isArray(openVehicleId)
      ? openVehicleId[0]
      : openVehicleId;
    if (!vehicleId || routeVehicleOpenRef.current === vehicleId) {
      return;
    }

    routeVehicleOpenRef.current = vehicleId;
    openAdminVehicle(vehicleId);
  }, [openAdminVehicle, openVehicleId]);

  const openAdminVehicleEdit = useCallback((vehicleId: string) => {
    if (vehicleDetailCloseTimerRef.current) {
      clearTimeout(vehicleDetailCloseTimerRef.current);
      vehicleDetailCloseTimerRef.current = null;
    }

    setSelectedVehicleId(vehicleId);
    setIsVehicleCreateOpen(false);
    setIsVehicleDetailOpen(true);
    setIsVehicleEditOpen(true);
  }, []);

  const openAdminVehicleCreate = useCallback(() => {
    router.push('/(app)/admin/vehicles/create');
  }, []);

  const closeAdminVehicleCreate = useCallback(() => {
    setIsVehicleCreateOpen(false);
  }, []);

  const closeAdminVehicleEdit = useCallback(() => {
    Keyboard.dismiss();
    setIsVehicleEditOpen(false);
  }, []);

  const closeAdminVehicle = useCallback(() => {
    setIsVehicleDetailOpen(false);
    setIsVehicleEditOpen(false);

    if (vehicleDetailCloseTimerRef.current) {
      clearTimeout(vehicleDetailCloseTimerRef.current);
    }

    vehicleDetailCloseTimerRef.current = setTimeout(() => {
      setSelectedVehicleId(null);
      vehicleDetailCloseTimerRef.current = null;
    }, APP_PAGE_TRANSITION_DURATION_MS);
  }, []);

  const refreshAdminVehicles = useCallback(() => {
    setVehiclesReloadKey((current) => current + 1);
  }, []);

  const refreshAdminVehicleDetail = useCallback(() => {
    setVehicleDetailReloadKey((current) => current + 1);
  }, []);

  const returnRefreshTrackerRef = useRef(new AdminReturnRefreshTracker());
  useEffect(() => {
    const tracker = returnRefreshTrackerRef.current;
    const unsubscribeEvents = realtime?.subscribe(batch => {
      tracker.receive(batch.resources.map(resource => resource.kind), batch.resync);
    });
    const unsubscribeStatus = realtime?.subscribeStatus(() => {
      if (realtime.getStatus() !== 'connected') tracker.invalidateAll();
    });
    // Separate create/edit routes record successful local mutations here even
    // before their server event arrives. Read-only navigation records nothing.
    const unsubscribeJournal = adminOverviewService.subscribe?.(() => tracker.invalidateAll());
    return () => { unsubscribeEvents?.(); unsubscribeStatus?.(); unsubscribeJournal?.(); };
  }, [adminOverviewService, realtime]);

  useFocusEffect(
    useCallback(() => {
      const tracker = returnRefreshTrackerRef.current;
      const dirty = tracker.focus();
      const leave = () => tracker.blur(realtime?.getStatus() === 'connected');
      if (!hasReceivedInitialFocusRef.current) {
        hasReceivedInitialFocusRef.current = true;
        return leave;
      }

      let active = true;
      const shouldResetOverview = activeTabIndexRef.current === 0;
      const transitionTimer = shouldResetOverview
        ? setTimeout(
            resetOverviewScrollPosition,
            APP_PAGE_TRANSITION_DURATION_MS + 16,
          )
        : null;

      if (shouldResetOverview) {
        resetOverviewScrollPosition();
      }
      if (dirty.has('users')) refreshAdminUsers();
      if (dirty.has('vehicles')) refreshAdminVehicles();
      const overviewRefresh = dirty.has('overview')
        ? refreshOverviewInBackground() : Promise.resolve();
      void overviewRefresh.finally(() => {
        if (active && shouldResetOverview) {
          resetOverviewScrollPosition();
        }
      });

      return () => {
        leave();
        active = false;
        if (transitionTimer) {
          clearTimeout(transitionTimer);
        }
      };
    }, [
      realtime,
      refreshAdminUsers,
      refreshAdminVehicles,
      refreshOverviewInBackground,
      resetOverviewScrollPosition,
    ]),
  );

  const completeAdminVehicleCreate = useCallback(
    (vehicle: VehicleDto) => {
      refreshAdminVehicles();
      setSelectedVehicleId(vehicle.id);
      setIsVehicleCreateOpen(false);
      setIsVehicleDetailOpen(true);
      setIsVehicleEditOpen(false);
    },
    [refreshAdminVehicles],
  );

  const completeAdminVehicleEdit = useCallback(() => {
    Keyboard.dismiss();
    setIsVehicleEditOpen(false);
    refreshAdminVehicles();
    refreshAdminVehicleDetail();
  }, [refreshAdminVehicleDetail, refreshAdminVehicles]);

  const peopleWorkspaceAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -detailTransitionProgress.value * viewportWidth },
    ],
  }));
  const vehicleWorkspaceAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -vehicleDetailTransitionProgress.value * viewportWidth },
    ],
  }));
  const peoplePageDepth = getAdminPeoplePageDepth({
    isCreateOpen: isPeopleCreateOpen,
    isDetailOpen: isPeopleDetailOpen,
    isEditOpen: isPeopleEditOpen,
  });
  const vehiclePageDepth = isVehicleEditOpen
    ? 2
    : isVehicleCreateOpen || isVehicleDetailOpen
      ? 1
      : 0;

  const pages = useMemo(
    () => [
      <OverviewPage
        error={overviewError}
        key="overview"
        model={overviewModel}
        onOpenAllAttentionEvents={openAllAttentionEvents}
        onOpenAllEvents={openAllEvents}
        onOpenAttentionEvent={openAttentionEvent}
        onOpenRecentEvent={openAdminRecentEvent}
        onOpenAccount={openAdminAccount}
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
          <View
            accessibilityElementsHidden={peoplePageDepth !== 0}
            importantForAccessibility={
              peoplePageDepth === 0 ? 'auto' : 'no-hide-descendants'
            }
            pointerEvents={peoplePageDepth === 0 ? 'auto' : 'none'}
            style={[styles.peoplePage, { width: viewportWidth }]}
          >
            <AdminUsersScreen
              bottomPadding={bottomDockPadding}
              onAddUser={openAdminUserCreate}
              onOpenAccount={openAdminAccount}
              onQueryChange={setPeopleQuery}
              onFilterChange={setPeopleFilter}
              onUserPress={openAdminUser}
              query={peopleQuery}
              reloadKey={peopleReloadKey}
              selectedFilter={peopleFilter}
              vehicleReloadKey={vehiclesReloadKey}
              vehicleService={adminVehiclesService}
              service={adminUsersService}
            />
          </View>
          <View
            accessibilityElementsHidden={peoplePageDepth !== 1}
            importantForAccessibility={
              peoplePageDepth === 1 ? 'auto' : 'no-hide-descendants'
            }
            pointerEvents={peoplePageDepth === 1 ? 'auto' : 'none'}
            style={[styles.peoplePage, { width: viewportWidth }]}
          >
            {isPeopleCreateOpen ? (
              <AdminCreateUserScreen
                bottomPadding={bottomDockPadding}
                onBack={closeAdminUserCreate}
                onCreated={completeAdminUserCreate}
                service={adminUsersService}
              />
            ) : selectedUserId ? (
              <AdminUserDetailScreen
                canDeleteUser={currentUser?.role === 'admin' && currentUser.id !== selectedUserId}
                bottomPadding={bottomDockPadding}
                onBack={closeAdminUser}
                onEditUser={openAdminUserEdit}
                onOpenCompletedOrdersHistory={(nextUserId) =>
                  router.push(`/(app)/admin/people/${nextUserId}/completed-orders`)
                }
                onOpenOrder={(orderId) =>
                  router.push(`/(app)/admin/orders/${orderId}`)
                }
                onOpenUserHistory={(nextUserId) =>
                  router.push(`/(app)/admin/people/${nextUserId}/history`)
                }
                onUserMutated={refreshAdminUsers}
                reloadKey={peopleDetailReloadKey}
                resourceOrderHistoryService={resourceOrderHistoryService}
                service={adminUsersService}
                userId={selectedUserId}
              />
            ) : null}
          </View>
          <View
            accessibilityElementsHidden={peoplePageDepth !== 2}
            importantForAccessibility={
              peoplePageDepth === 2 ? 'auto' : 'no-hide-descendants'
            }
            pointerEvents={peoplePageDepth === 2 ? 'auto' : 'none'}
            style={[styles.peoplePage, { width: viewportWidth }]}
          >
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
      <View key="vehicles" style={styles.vehiclesViewport}>
        <Animated.View
          style={[
            styles.vehiclePages,
            { width: viewportWidth * 3 },
            vehicleWorkspaceAnimatedStyle,
          ]}
        >
          <View
            accessibilityElementsHidden={vehiclePageDepth !== 0}
            importantForAccessibility={
              vehiclePageDepth === 0 ? 'auto' : 'no-hide-descendants'
            }
            pointerEvents={vehiclePageDepth === 0 ? 'auto' : 'none'}
            style={[styles.vehiclePage, { width: viewportWidth }]}
          >
            <AdminVehiclesScreen
              bottomPadding={bottomDockPadding}
              onAddVehicle={openAdminVehicleCreate}
              onOpenAccount={openAdminAccount}
              onQueryChange={setVehicleQuery}
              onVehiclePress={openAdminVehicle}
              query={vehicleQuery}
              reloadKey={vehiclesReloadKey}
              service={adminVehiclesService}
            />
          </View>
          <View
            accessibilityElementsHidden={vehiclePageDepth !== 1}
            importantForAccessibility={
              vehiclePageDepth === 1 ? 'auto' : 'no-hide-descendants'
            }
            pointerEvents={vehiclePageDepth === 1 ? 'auto' : 'none'}
            style={[styles.vehiclePage, { width: viewportWidth }]}
          >
            {isVehicleCreateOpen ? (
              <AdminCreateVehicleScreen
                bottomPadding={bottomDockPadding}
                onBack={closeAdminVehicleCreate}
                onCreated={completeAdminVehicleCreate}
                service={adminVehiclesService}
              />
            ) : selectedVehicleId ? (
              <AdminVehicleDetailScreen
                bottomPadding={bottomDockPadding}
                onBack={closeAdminVehicle}
                onEditVehicle={openAdminVehicleEdit}
                onOpenAssignedDriver={openAssignedDriverFromVehicle}
                onOpenCompletedOrdersHistory={(nextVehicleId) =>
                  router.push(`/(app)/admin/vehicles/${nextVehicleId}/completed-orders`)
                }
                onOpenOrder={(orderId) =>
                  router.push(`/(app)/admin/orders/${orderId}`)
                }
                onOpenVehicleHistory={(nextVehicleId) =>
                  router.push(`/(app)/admin/vehicles/${nextVehicleId}/history`)
                }
                onVehicleMutated={() => {
                  refreshAdminVehicles();
                  refreshAdminUsers();
                }}
                reloadKey={vehicleDetailReloadKey}
                resourceOrderHistoryService={resourceOrderHistoryService}
                service={adminVehiclesService}
                vehicleId={selectedVehicleId}
              />
            ) : null}
          </View>
          <View
            accessibilityElementsHidden={vehiclePageDepth !== 2}
            importantForAccessibility={
              vehiclePageDepth === 2 ? 'auto' : 'no-hide-descendants'
            }
            pointerEvents={vehiclePageDepth === 2 ? 'auto' : 'none'}
            style={[styles.vehiclePage, { width: viewportWidth }]}
          >
            {selectedVehicleId ? (
              <AdminEditVehicleScreen
                bottomPadding={bottomDockPadding}
                onBack={closeAdminVehicleEdit}
                onSaved={completeAdminVehicleEdit}
                service={adminVehiclesService}
                vehicleId={selectedVehicleId}
              />
            ) : null}
          </View>
        </Animated.View>
      </View>,
      <DispatcherOrdersList
        contentHorizontalPadding={16}
        key="orders"
        onOpenOrder={openAdminOrder}
        onOpenAccount={openAdminAccount}
      />,
    ],
    [
      bottomDockPadding,
      currentUser,
      adminVehiclesService,
      adminUsersService,
      closeAdminUserCreate,
      closeAdminUser,
      closeAdminUserEdit,
      closeAdminVehicle,
      closeAdminVehicleCreate,
      closeAdminVehicleEdit,
      completeAdminUserCreate,
      completeAdminUserEdit,
      completeAdminVehicleCreate,
      completeAdminVehicleEdit,
      openAdminUser,
      openAdminUserCreate,
      openAdminUserEdit,
      openAdminVehicleCreate,
      openAdminVehicleEdit,
      resourceOrderHistoryService,
      openAssignedDriverFromVehicle,
      openAdminVehicle,
      openAdminOrder,
      openAdminRecentEvent,
      openAllEvents,
      openAllAttentionEvents,
      openAttentionEvent,
      openAdminAccount,
      overviewError,
      overviewModel,
      overviewStatus,
      isPeopleCreateOpen,
      peopleDetailReloadKey,
      peoplePageDepth,
      peopleQuery,
      peopleReloadKey,
      peopleFilter,
      peopleWorkspaceAnimatedStyle,
      vehicleWorkspaceAnimatedStyle,
      refreshAdminUsers,
      refreshAdminVehicles,
      refreshOverview,
      selectedUserId,
      selectedVehicleId,
      isVehicleCreateOpen,
      vehicleDetailReloadKey,
      vehiclePageDepth,
      vehicleQuery,
      vehiclesReloadKey,
      viewportWidth,
    ],
  );

  useEffect(() => {
    detailTransitionProgress.value = withTiming(peoplePageDepth, {
      duration: APP_PAGE_TRANSITION_DURATION_MS,
      easing: APP_PAGE_TRANSITION_EASING,
      reduceMotion: ReduceMotion.System,
    });
  }, [
    detailTransitionProgress,
    peoplePageDepth,
  ]);

  useEffect(() => {
    vehicleDetailTransitionProgress.value = withTiming(
      vehiclePageDepth,
      {
        duration: APP_PAGE_TRANSITION_DURATION_MS,
        easing: APP_PAGE_TRANSITION_EASING,
        reduceMotion: ReduceMotion.System,
      },
    );
  }, [
    vehiclePageDepth,
    vehicleDetailTransitionProgress,
  ]);

  useEffect(
    () => () => {
      if (allEventsOpenTimerRef.current) {
        clearTimeout(allEventsOpenTimerRef.current);
      }
      if (attentionEventsOpenTimerRef.current) {
        clearTimeout(attentionEventsOpenTimerRef.current);
      }
      if (detailCloseTimerRef.current) {
        clearTimeout(detailCloseTimerRef.current);
      }
      if (vehicleDetailCloseTimerRef.current) {
        clearTimeout(vehicleDetailCloseTimerRef.current);
      }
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
      x: getAdminPagerOffset(
        activeTabIndexRef.current,
        viewportWidth,
        ADMIN_TABS.length,
      ),
      y: 0,
    });
    // eslint-disable-next-line react-hooks/immutability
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
      if (nextIndex === 0) {
        resetOverviewScrollPosition();
      }
      // A diagonal swipe must never leave the horizontal pager vertically offset.
      pagerRef.current?.scrollTo({
        animated: false,
        x: getAdminPagerOffset(nextIndex, viewportWidth, ADMIN_TABS.length),
        y: 0,
      });
      // The derived indicator must land on the same exact page as native paging.
      // eslint-disable-next-line react-hooks/immutability
      tabProgress.value = nextIndex;
    },
    [
      isPagerTabTransitioningInReact,
      pagerRef,
      resetOverviewScrollPosition,
      tabProgress,
      viewportWidth,
    ],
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
            automaticallyAdjustContentInsets={false}
            contentContainerStyle={[
              styles.pagerContent,
              { width: viewportWidth * ADMIN_TABS.length },
            ]}
            contentInsetAdjustmentBehavior="never"
            keyboardShouldPersistTaps="handled"
            alwaysBounceVertical={false}
            directionalLockEnabled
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
                <ReadViewActivityContext.Provider value={activeTabIndex === index}>
                  {ADMIN_TABS[index].key === 'people' ||
                  ADMIN_TABS[index].key === 'vehicles' ||
                  ADMIN_TABS[index].key === 'orders' ? (
                    page
                  ) : (
                    <ScrollView
                      automaticallyAdjustContentInsets={false}
                      contentContainerStyle={[
                        styles.pageContent,
                        { paddingBottom: 18 },
                      ]}
                      contentInsetAdjustmentBehavior="never"
                      keyboardShouldPersistTaps="handled"
                      ref={
                        ADMIN_TABS[index].key === 'overview'
                          ? overviewScrollRef
                          : undefined
                      }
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
                </ReadViewActivityContext.Provider>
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
      <AdminAttentionEventDetailModal
        event={overviewModel?.attentionEvents.find((event) => event.id === selectedAttentionEvent?.id) ?? selectedAttentionEvent}
        onClose={closeAttentionEventModal}
        onClosed={finishAttentionEventModalClose}
        onOpenVehicle={openAttentionVehicleFromModal}
        visible={Boolean(selectedAttentionEvent)}
      />
    </SafeAreaView>
  );
}

function OverviewPage({
  error,
  model,
  onOpenAllAttentionEvents,
  onOpenAllEvents,
  onOpenAttentionEvent,
  onOpenRecentEvent,
  onOpenAccount,
  onRefresh,
  status,
}: {
  error: Error | null;
  model: AdminOverviewModel | null;
  onOpenAllAttentionEvents(): void;
  onOpenAllEvents(): void;
  onOpenAttentionEvent(event: AdminAttentionEvent): void;
  onOpenRecentEvent(event: AdminRecentEvent): void;
  onOpenAccount(): void;
  onRefresh(): void;
  status: 'error' | 'idle' | 'loading' | 'refreshing' | 'success';
}) {
  const overviewAttentionEvents = useMemo(
    () => (model ? getOverviewAttentionEvents(model.attentionEvents) : []),
    [model],
  );
  const overviewRecentEvents = useMemo(
    () => (model ? getOverviewRecentEvents(model.recentEvents) : []),
    [model],
  );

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
              ios: 'person.crop.circle',
              android: 'account_circle',
              web: 'person',
            }}
            size={21}
            tintColor={colors.primary}
          />
        </Pressable>
      </View>

      {!model ? (
        <AdminOverviewStateCard
          error={error}
          onRefresh={onRefresh}
          status={status}
        />
      ) : (
        <>
          {error ? (
            <AdminOverviewRefreshError onRefresh={onRefresh} />
          ) : null}
          <View style={styles.metricsGrid}>
        {model.metrics.map((metric) => (
          <MetricCard key={metric.label} metric={metric} />
        ))}
      </View>

      <SectionHeader
        accessibilityLabel="Переглянути всі події, що потребують уваги"
        actionLabel="Всі події"
        count={model.attentionEvents.length}
        icon="⚠"
        onPress={onOpenAllAttentionEvents}
        title="ПОТРЕБУЄ УВАГИ"
      />
          <View style={styles.listCard}>
        {model.attentionEvents.length === 0 ? (
          <Text style={styles.overviewEmptyText}>Подій, що потребують уваги, немає.</Text>
        ) : overviewAttentionEvents.map((event, index) => (
          <AdminAttentionEventRow
            event={event}
            isLast={index === overviewAttentionEvents.length - 1}
            key={event.id}
            onPress={() => onOpenAttentionEvent(event)}
          />
        ))}
      </View>

      <SectionHeader
        accessibilityLabel="Переглянути всі останні події"
        actionLabel="Всі події"
        onPress={onOpenAllEvents}
        title="ОСТАННІ ПОДІЇ"
      />
          <View style={styles.listCard}>
        {model.recentEvents.length === 0 ? (
          <Text style={styles.overviewEmptyText}>Останніх подій поки немає.</Text>
        ) : overviewRecentEvents.map((event, index) => (
          <AdminRecentEventRow
            event={event}
            isLast={index === overviewRecentEvents.length - 1}
            key={event.id}
            onPress={
              event.targetId && event.targetType
                ? () => onOpenRecentEvent(event)
                : undefined
            }
          />
        ))}
          </View>
        </>
      )}
    </>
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
  accessibilityLabel,
  actionLabel,
  count,
  icon,
  onPress,
  title,
}: {
  accessibilityLabel: string;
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
        accessibilityLabel={accessibilityLabel}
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
  vehiclesViewport: { flex: 1, overflow: 'hidden' },
  vehiclePages: {
    flex: 1,
    flexDirection: 'row',
  },
  vehiclePage: { height: '100%' },
  pageScroll: { flex: 1 },
  pageContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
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
  settingsFallback: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 22,
  },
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
