import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import { useAppServices } from '@/state/AppServicesProvider';

import {
  AdminOverviewRefreshError,
  AdminOverviewStateCard,
} from './AdminOverviewFeedback';
import { AdminRecentEventRow } from './AdminRecentEventRow';
import {
  ADMIN_EVENTS_PAGE_SIZE,
  getRecentEventsPage,
} from './adminOverviewSelectors';
import type {
  AdminOverviewService,
  AdminRecentEvent,
} from './adminOverviewModel';
import { useAdminOverview } from './useAdminOverview';

type PersistedEventsState = {
  error: Error | null;
  events: AdminRecentEvent[] | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  nextCursor: string | null;
  status: 'error' | 'idle' | 'loading' | 'refreshing' | 'success';
};

const appendUniqueEvents = (
  currentEvents: readonly AdminRecentEvent[],
  nextEvents: readonly AdminRecentEvent[],
) => {
  const knownIds = new Set(currentEvents.map((event) => event.id));
  return [
    ...currentEvents,
    ...nextEvents.filter((event) => !knownIds.has(event.id)),
  ];
};

function usePersistedAdminEvents(service: AdminOverviewService) {
  const latestRequestRef = useRef(0);
  const [state, setState] = useState<PersistedEventsState>({
    error: null,
    events: null,
    hasMore: false,
    isLoadingMore: false,
    nextCursor: null,
    status: 'idle',
  });

  const loadFirstPage = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      const loadPage = service.listRecentEventsPage;
      if (!loadPage) {
        return;
      }

      const requestId = latestRequestRef.current + 1;
      latestRequestRef.current = requestId;
      setState((current) => ({
        ...current,
        error: null,
        isLoadingMore: false,
        status: mode,
      }));

      try {
        const result = await loadPage.call(service, {
          limit: ADMIN_EVENTS_PAGE_SIZE,
        });
        if (latestRequestRef.current === requestId) {
          setState({
            error: null,
            events: result.items,
            hasMore: result.hasMore,
            isLoadingMore: false,
            nextCursor: result.nextCursor,
            status: 'success',
          });
        }
      } catch (error) {
        if (latestRequestRef.current === requestId) {
          setState((current) => ({
            ...current,
            error: error instanceof Error ? error : new Error('Unknown error'),
            isLoadingMore: false,
            status: current.events ? 'success' : 'error',
          }));
        }
      }
    },
    [service],
  );

  const loadMore = useCallback(async () => {
    const loadPage = service.listRecentEventsPage;
    if (
      !loadPage ||
      !state.hasMore ||
      !state.nextCursor ||
      state.isLoadingMore
    ) {
      return;
    }

    const requestId = latestRequestRef.current + 1;
    latestRequestRef.current = requestId;
    setState((current) => ({ ...current, error: null, isLoadingMore: true }));

    try {
      const result = await loadPage.call(service, {
        cursor: state.nextCursor,
        limit: ADMIN_EVENTS_PAGE_SIZE,
      });
      if (latestRequestRef.current === requestId) {
        setState((current) => ({
          error: null,
          events: appendUniqueEvents(current.events ?? [], result.items),
          hasMore: result.hasMore,
          isLoadingMore: false,
          nextCursor: result.nextCursor,
          status: 'success',
        }));
      }
    } catch (error) {
      if (latestRequestRef.current === requestId) {
        setState((current) => ({
          ...current,
          error: error instanceof Error ? error : new Error('Unknown error'),
          isLoadingMore: false,
          status: current.events ? 'success' : 'error',
        }));
      }
    }
  }, [service, state.hasMore, state.isLoadingMore, state.nextCursor]);

  useEffect(() => {
    if (service.listRecentEventsPage) {
      void loadFirstPage('loading');
    }
  }, [loadFirstPage, service]);

  return {
    ...state,
    isSupported: Boolean(service.listRecentEventsPage),
    loadMore,
    refresh: () => loadFirstPage('refreshing'),
  };
}

export function AdminEventsScreen() {
  const insets = useSafeAreaInsets();
  const { adminOverviewService } = useAppServices();
  // Persisted history owns this screen when available. The overview is only
  // needed by services that provide the legacy preview-based history.
  const { error, model, refresh, status } = useAdminOverview(
    adminOverviewService,
    !adminOverviewService.listRecentEventsPage,
  );
  const persistedEvents = usePersistedAdminEvents(adminOverviewService);
  const [page, setPage] = useState(1);
  const isLoadingMoreRef = useRef(false);
  const totalEventCount = model?.recentEvents.length ?? 0;
  const previewEvents = useMemo(
    () => (model ? getRecentEventsPage(model.recentEvents, page) : []),
    [model, page],
  );
  const events = persistedEvents.isSupported
    ? (persistedEvents.events ?? [])
    : previewEvents;
  const hasMore = persistedEvents.isSupported
    ? persistedEvents.hasMore
    : events.length < totalEventCount;
  const activeError = persistedEvents.isSupported ? persistedEvents.error : error;
  const activeStatus = persistedEvents.isSupported ? persistedEvents.status : status;
  const isInitialLoad = persistedEvents.isSupported
    ? persistedEvents.events === null
    : !model;

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace('/(app)/admin');
  }, []);

  const openEventTarget = useCallback((event: (typeof events)[number]) => {
    if (!event.targetId || !event.targetType) {
      return;
    }

    if (event.targetType === 'order') {
      router.push(`/(app)/admin/orders/${event.targetId}`);
      return;
    }

    if (event.targetType === 'vehicle') {
      router.push(`/(app)/admin/vehicles/${event.targetId}`);
      return;
    }

    router.push(`/(app)/admin/people/${event.targetId}`);
  }, []);

  const loadMore = useCallback(() => {
    if (persistedEvents.isSupported) {
      void persistedEvents.loadMore();
      return;
    }

    if (!hasMore || isLoadingMoreRef.current) {
      return;
    }

    isLoadingMoreRef.current = true;
    setPage((current) => current + 1);
  }, [hasMore, persistedEvents]);

  const refreshEvents = useCallback(() => {
    if (persistedEvents.isSupported) {
      void persistedEvents.refresh();
      return;
    }

    isLoadingMoreRef.current = false;
    setPage(1);
    void refresh();
  }, [persistedEvents, refresh]);

  useEffect(() => {
    isLoadingMoreRef.current = false;
  }, [events.length]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Повернутися до огляду"
          accessibilityRole="button"
          hitSlop={8}
          onPress={goBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <SymbolView
            fallback={<Text style={styles.backFallback}>‹</Text>}
            name={{
              ios: 'chevron.left',
              android: 'arrow_back',
              web: 'arrow_back',
            }}
            size={21}
            tintColor={colors.primary}
          />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text maxFontSizeMultiplier={1.15} style={styles.title}>
            Всі події
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.subtitle}>
            Повна історія останніх подій у системі
          </Text>
        </View>
      </View>

      {isInitialLoad ? (
        <AdminOverviewStateCard
          error={activeError}
          onRefresh={refreshEvents}
          status={activeStatus}
        />
      ) : (
        <FlatList
          ListEmptyComponent={<AdminEventsEmptyState />}
          ListFooterComponent={
            hasMore ? (
              <AdminEventsLoadMore onPress={loadMore} />
            ) : null
          }
          ListHeaderComponent={
            activeError ? (
              <AdminOverviewRefreshError onRefresh={refreshEvents} />
            ) : null
          }
          contentContainerStyle={[
            styles.listContent,
            {
              paddingBottom: Math.max(insets.bottom + 18, 28),
            },
          ]}
          data={events}
          initialNumToRender={ADMIN_EVENTS_PAGE_SIZE}
          keyExtractor={(event) => event.id}
          keyboardShouldPersistTaps="handled"
          maxToRenderPerBatch={ADMIN_EVENTS_PAGE_SIZE}
          onEndReached={loadMore}
          onEndReachedThreshold={0.35}
          refreshControl={
            <RefreshControl
              onRefresh={refreshEvents}
              refreshing={activeStatus === 'refreshing'}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item, index }) => (
            <View
              style={[
                styles.eventCardRow,
                index === 0 && styles.eventCardRowFirst,
                index === events.length - 1 && styles.eventCardRowLast,
              ]}
            >
              <AdminRecentEventRow
                event={item}
                isLast={index === events.length - 1}
                onPress={
                  item.targetId && item.targetType
                    ? () => openEventTarget(item)
                    : undefined
                }
              />
            </View>
          )}
          showsVerticalScrollIndicator={false}
          style={styles.list}
        />
      )}
    </SafeAreaView>
  );
}

function AdminEventsLoadMore({ onPress }: { onPress(): void }) {
  return (
    <Pressable
      accessibilityLabel="Показати наступні події"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.loadMoreButton,
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.loadMoreText}>Показати ще 20</Text>
      <SymbolView
        fallback={<Text style={styles.loadMoreFallback}>↓</Text>}
        name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }}
        size={15}
        tintColor={colors.info}
      />
    </Pressable>
  );
}

function AdminEventsEmptyState() {
  return (
    <View style={styles.emptyCard}>
      <Text style={styles.emptyTitle}>Подій поки немає</Text>
      <Text style={styles.emptyText}>
        Нові події з’являться тут після змін у системі.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 15,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  backFallback: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 30,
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
  list: { flex: 1 },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  eventCardRow: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
  },
  eventCardRowFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    ...shadows.card,
  },
  eventCardRowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
  },
  emptyCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 20,
    ...shadows.card,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyText: {
    marginTop: 6,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  loadMoreButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  loadMoreText: {
    color: colors.info,
    fontSize: 14,
    fontWeight: '800',
  },
  loadMoreFallback: {
    color: colors.info,
    fontSize: 16,
    fontWeight: '800',
  },
  pressed: { opacity: 0.78 },
});
