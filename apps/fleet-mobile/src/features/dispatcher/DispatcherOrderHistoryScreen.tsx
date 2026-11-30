import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import {
  getOrderHistoryBackHref,
  getWorkspaceRootHref,
  type ManagementWorkspaceRole,
} from '@/features/workspaceBackNavigation';
import type { OrderDetail, OrderHistoryEntry } from '@/services/orders/ordersModel';
import { useAppServices } from '@/state/AppServicesProvider';
import { useOrders } from '@/state/OrdersProvider';

import {
  getHistoryDateLabel,
  getOrderHistoryEventTitle,
  getOrderHistoryTone,
  getVisibleOrderHistoryChanges,
  presentOrderHistoryChange,
  sortOrderHistoryNewestFirst,
  type VehicleHistoryLabel,
} from './dispatcherOrderHistoryModel';
import {
  classLabels,
  dispatcherBadgeColors,
  formatDateTime,
  formatTime,
  getDispatcherStatusTone,
  priorityLabels,
  statusLabels,
} from './orderPresentation';

type ScreenState = {
  error: Error | null;
  hasMore: boolean;
  history: OrderHistoryEntry[];
  historyError: Error | null;
  isLoadingMore: boolean;
  loadMoreError: Error | null;
  nextCursor: string | null;
  order: OrderDetail | null;
  status: 'error' | 'loading' | 'not_found' | 'refreshing' | 'success';
};

export function DispatcherOrderHistoryScreen() {
  return <OrderHistoryScreen mode="dispatcher" />;
}

export function AdminOrderHistoryScreen() {
  return <OrderHistoryScreen mode="admin" />;
}

export function LogistOrderHistoryScreen() {
  return <OrderHistoryScreen mode="logist" />;
}

function OrderHistoryScreen({ mode }: { mode: ManagementWorkspaceRole }) {
  const { config, ordersService } = useAppServices();
  const { detailsById, getOrder, ordersById } = useOrders();
  const detailsByIdRef = useRef(detailsById);
  const historyRequestRef = useRef<AbortController | null>(null);
  const historyPageRequestRef = useRef<AbortController | null>(null);
  useEffect(() => {
    detailsByIdRef.current = detailsById;
  }, [detailsById]);
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const [state, setState] = useState<ScreenState>({
    error: null,
    hasMore: false,
    history: [],
    historyError: null,
    isLoadingMore: false,
    loadMoreError: null,
    nextCursor: null,
    order: null,
    status: 'loading',
  });

  const load = useCallback(async (refresh = false) => {
    if (!id) {
      setState({ error: null, hasMore: false, history: [], historyError: null, isLoadingMore: false, loadMoreError: null, nextCursor: null, order: null, status: 'not_found' });
      return;
    }
    setState((current) => ({ ...current, error: null, status: refresh ? 'refreshing' : 'loading' }));
    historyRequestRef.current?.abort();
    historyPageRequestRef.current?.abort();
    const historyRequest = new AbortController();
    historyRequestRef.current = historyRequest;
    let didTimeout = false;
    const requestTimeout = setTimeout(() => {
      didTimeout = true;
      historyRequest.abort();
    }, config.apiTimeoutMs);
    // A timeline needs only the order and its audit records. Vehicle labels are
    // already included in current history DTOs and can also be derived from the
    // shared order cache below. Waiting for the whole vehicle directory (and
    // then individual retired vehicles) made this screen stay on its loader
    // whenever the independent resources endpoint was slow or rate-limited.
    const cachedOrder = detailsByIdRef.current[id];
    const [orderResult, historyResult] = await Promise.allSettled([
      cachedOrder
        ? Promise.resolve(cachedOrder)
        : getOrder(id),
      ordersService.listOrderHistoryPage(id, { limit: 50, signal: historyRequest.signal }),
    ]);
    clearTimeout(requestTimeout);
    if (historyRequestRef.current === historyRequest) {
      historyRequestRef.current = null;
    }
    if (historyRequest.signal.aborted && !didTimeout) {
      return;
    }
    if (orderResult.status === 'rejected') {
      if (
        (orderResult.reason as { code?: string; kind?: string })?.code === 'ORDER_NOT_FOUND' ||
        (orderResult.reason as { kind?: string })?.kind === 'not_found'
      ) {
        setState({ error: null, hasMore: false, history: [], historyError: null, isLoadingMore: false, loadMoreError: null, nextCursor: null, order: null, status: 'not_found' });
        return;
      }
      setState((current) => ({
        ...current,
        error: orderResult.reason instanceof Error ? orderResult.reason : new Error('Unknown error'),
        status: 'error',
      }));
      return;
    }
    const historyPage = historyResult.status === 'fulfilled'
      ? historyResult.value
      : { hasMore: false, items: [], nextCursor: null };
    setState({
      error: null,
      hasMore: historyPage.hasMore,
      history: historyPage.items,
      historyError:
        historyResult.status === 'rejected'
          ? historyResult.reason instanceof Error
            ? historyResult.reason
            : new Error('Unknown error')
          : null,
      isLoadingMore: false,
      loadMoreError: null,
      nextCursor: historyPage.nextCursor,
      order: orderResult.value,
      status: 'success',
    });
  }, [config.apiTimeoutMs, getOrder, id, ordersService]);

  useRealtimeInvalidation('order', () => load(true), id);

  const loadMore = useCallback(async () => {
    if (
      !id
      || state.status !== 'success'
      || state.historyError
      || state.isLoadingMore
      || !state.hasMore
      || !state.nextCursor
    ) {
      return;
    }
    const cursor = state.nextCursor;
    historyPageRequestRef.current?.abort();
    const historyRequest = new AbortController();
    historyPageRequestRef.current = historyRequest;
    let didTimeout = false;
    const requestTimeout = setTimeout(() => {
      didTimeout = true;
      historyRequest.abort();
    }, config.apiTimeoutMs);
    setState((current) => ({ ...current, isLoadingMore: true, loadMoreError: null }));

    try {
      const page = await ordersService.listOrderHistoryPage(id, {
        cursor,
        limit: 50,
        signal: historyRequest.signal,
      });
      if (historyRequest.signal.aborted && !didTimeout) return;
      setState((current) => {
        if (current.nextCursor !== cursor) return current;
        const knownIds = new Set(current.history.map((entry) => entry.id));
        return {
          ...current,
          hasMore: page.hasMore,
          history: [...current.history, ...page.items.filter((entry) => !knownIds.has(entry.id))],
          isLoadingMore: false,
          loadMoreError: null,
          nextCursor: page.nextCursor,
        };
      });
    } catch (error) {
      if (historyRequest.signal.aborted && !didTimeout) return;
      setState((current) => current.nextCursor !== cursor
        ? current
        : {
            ...current,
            isLoadingMore: false,
            loadMoreError: error instanceof Error ? error : new Error('Unknown error'),
          });
    } finally {
      clearTimeout(requestTimeout);
      if (historyPageRequestRef.current === historyRequest) {
        historyPageRequestRef.current = null;
      }
    }
  }, [config.apiTimeoutMs, id, ordersService, state.hasMore, state.historyError, state.isLoadingMore, state.nextCursor, state.status]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      historyRequestRef.current?.abort();
      historyRequestRef.current = null;
      historyPageRequestRef.current?.abort();
      historyPageRequestRef.current = null;
    };
  }, [load]));

  const history = useMemo(() => sortOrderHistoryNewestFirst(state.history), [state.history]);
  const vehicleLabels = useMemo(() => {
    const labels: Record<string, VehicleHistoryLabel> = {};
    for (const order of Object.values(ordersById)) {
      if (order.assignedVehicle) {
        labels[order.assignedVehicle.id] = {
          primary: order.assignedVehicle.plateNumber || order.assignedVehicle.boardNumber,
          secondary: order.assignedVehicle.model,
        };
      }
    }
    if (state.order?.assignedVehicle) {
      labels[state.order.assignedVehicle.id] = {
        primary: state.order.assignedVehicle.plateNumber || state.order.assignedVehicle.boardNumber,
        secondary: state.order.assignedVehicle.model,
      };
    }
    return labels;
  }, [ordersById, state.order]);
  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(id
      ? getOrderHistoryBackHref(mode, id)
      : getWorkspaceRootHref(mode));
  }, [id, mode]);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.screen}>
        <FlatList
          contentContainerStyle={styles.content}
          data={state.status === 'success' && !state.historyError ? history : []}
          initialNumToRender={10}
          keyExtractor={(entry) => entry.id}
          ListFooterComponent={<HistoryFooter
            hasItems={history.length > 0}
            hasMore={state.hasMore}
            loading={state.isLoadingMore}
            onRetry={() => void loadMore()}
            retryError={state.loadMoreError}
            visible={state.status === 'success' && !state.historyError}
          />}
          ListHeaderComponent={(
            <View style={styles.headerContent}>
              <HistoryHeader orderNumber={state.order?.orderNumber} onBack={goBack} />
              {state.status === 'loading' ? <StateCard loading title="Завантажуємо історію змін…" /> : null}
              {state.status === 'not_found' ? <StateCard action="Повернутися назад" onAction={goBack} title="Замовлення не знайдено" text="Можливо, воно більше недоступне." /> : null}
              {state.status === 'error' ? <StateCard action="Спробувати ще раз" onAction={() => void load()} title="Не вдалося завантажити історію змін" text="Спробуйте повторити запит." /> : null}
              {state.status === 'success' && state.order ? (
                <>
                  <OrderSummary order={state.order} />
                  <View style={[
                    styles.historySurface,
                    !state.historyError && history.length > 0
                      ? styles.historySurfaceOpen
                      : null,
                  ]}>
                    <View style={styles.historyToolbar}>
                      <View style={styles.historyInfo}>
                        <SymbolView name={{ android: 'verified_user', ios: 'checkmark.shield', web: 'verified_user' }} size={18} tintColor={colors.textMuted} />
                        <Text style={styles.historyInfoText}>Усі зміни зберігаються в системі</Text>
                      </View>
                    </View>
                    {state.historyError ? <HistoryError error={state.historyError} onRetry={() => void load()} /> : null}
                    {!state.historyError && history.length === 0 ? <EmptyHistory /> : null}
                  </View>
                </>
              ) : null}
            </View>
          )}
          maxToRenderPerBatch={10}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.45}
          refreshControl={<RefreshControl onRefresh={() => void load(true)} refreshing={state.status === 'refreshing'} tintColor={colors.primary} />}
          removeClippedSubviews
          renderItem={({ index, item }) => (
            <View style={styles.historyEventSurface}>
              <TimelineEvent
                currentVersion={state.order?.version ?? 1}
                entry={item}
                isLast={index === history.length - 1}
                vehicleLabels={vehicleLabels}
              />
            </View>
          )}
          showsVerticalScrollIndicator={false}
          windowSize={5}
        />
      </View>
    </SafeAreaView>
  );
}

function HistoryHeader({ onBack, orderNumber }: { onBack(): void; orderNumber?: string }) {
  return <View style={styles.header}>
    <Pressable accessibilityLabel="Назад" accessibilityRole="button" hitSlop={8} onPress={onBack} style={styles.backButton}><Text style={styles.backText}>‹</Text></Pressable>
    <View pointerEvents="none" style={styles.headerCenter}><Text style={styles.headerTitle}>Історія змін</Text>{orderNumber ? <Text style={styles.headerSubtitle}>{orderNumber}</Text> : null}</View>
    <View style={styles.headerSpacer} />
  </View>;
}

function OrderSummary({ order }: { order: OrderDetail }) {
  const statusTone = getDispatcherStatusTone(order.status);
  return <View style={styles.summaryCard}>
    <View style={[styles.summaryIcon, order.priority === 'urgent' ? styles.summaryUrgent : styles.summaryPlanned]}>
      <SymbolView name={order.priority === 'urgent' ? { android: 'access_time', ios: 'clock', web: 'access_time' } : { android: 'event', ios: 'calendar', web: 'event' }} size={24} tintColor={order.priority === 'urgent' ? colors.danger : colors.primary} />
    </View>
    <View style={styles.summaryCopy}>
      <Text style={styles.summaryNumber}>{order.orderNumber}</Text>
      <View style={styles.summaryBadges}>
        <Badge label={priorityLabels[order.priority]} tone={order.priority === 'urgent' ? 'danger' : 'info'} />
        <Badge label={classLabels[order.serviceClass]} tone={order.serviceClass === 'vip' ? 'vip' : 'standard'} />
        <Badge label={statusLabels[order.status]} tone={statusTone} />
      </View>
      <Text style={styles.summaryCreated}>Створено {formatDateTime(order.createdAt)}{order.dispatcherName ? ` · Диспетчер: ${order.dispatcherName}` : ''}</Text>
    </View>
  </View>;
}

function Badge({ label, tone }: { label: string; tone: keyof typeof dispatcherBadgeColors }) {
  return <View style={[styles.badge, { backgroundColor: dispatcherBadgeColors[tone].background }]}><Text style={[styles.badgeText, { color: dispatcherBadgeColors[tone].foreground }]}>{label}</Text></View>;
}

function TimelineEvent({ currentVersion, entry, isLast, vehicleLabels }: { currentVersion: number; entry: OrderHistoryEntry; isLast: boolean; vehicleLabels: Readonly<Record<string, VehicleHistoryLabel>> }) {
  const tone = getOrderHistoryTone(entry);
  const changes = getVisibleOrderHistoryChanges(entry)
    .map((change) => presentOrderHistoryChange(change, { vehicleLabels }))
    .filter((change): change is NonNullable<typeof change> => change !== null);
  const title = getOrderHistoryEventTitle(entry);
  const current = entry.versionAfter === currentVersion;
  return <View accessibilityLabel={`${getHistoryDateLabel(entry.occurredAt)}, ${formatTime(entry.occurredAt)}. ${entry.actor.name}. ${title}.`} style={styles.timelineEvent}>
    <View style={styles.timelineRail}><View style={[styles.timelineDot, { backgroundColor: dispatcherBadgeColors[tone].foreground }]} />{!isLast ? <View style={styles.timelineLine} /> : null}</View>
    <View style={styles.timelineContent}>
      <View style={styles.timelineDate}><Text style={styles.timelineDay}>{getHistoryDateLabel(entry.occurredAt)}</Text><Text style={styles.timelineTime}>{formatTime(entry.occurredAt)}</Text></View>
      <View style={styles.eventCard}>
        <View style={styles.eventHeader}><View style={[styles.eventIcon, { backgroundColor: dispatcherBadgeColors[tone].background }]}><SymbolView name={entry.type === 'created' ? { android: 'note_add', ios: 'doc.badge.plus', web: 'note_add' } : { android: 'edit', ios: 'pencil', web: 'edit' }} size={19} tintColor={dispatcherBadgeColors[tone].foreground} /></View><View style={styles.eventCopy}><Text style={styles.eventTitle}>{title}</Text><Text style={styles.eventActor}>{entry.actor.name}</Text></View>{current ? <View accessibilityLabel="Поточна версія" style={styles.currentBadge}><Text style={styles.currentBadgeText}>Поточна версія</Text></View> : null}</View>
        {entry.type === 'created' ? <Text style={styles.creationText}>Початкові дані замовлення</Text> : null}
        {changes.map((change, index) => <ChangeBlock change={change} key={`${entry.id}-${index}`} />)}
      </View>
    </View>
  </View>;
}

function ChangeBlock({ change }: { change: NonNullable<ReturnType<typeof presentOrderHistoryChange>> }) {
  return <View style={styles.changeBlock}><Text style={styles.changeLabel}>Змінено поле «{change.label}»</Text><View style={styles.changeValues}><View style={styles.changeValue}><Text style={styles.valueLabel}>Було</Text><Text style={styles.valueText}>{change.before}</Text>{change.beforeSecondary ? <Text style={styles.valueSecondaryText}>{change.beforeSecondary}</Text> : null}</View><Text accessibilityElementsHidden style={styles.changeArrow}>→</Text><View style={styles.changeValue}><Text style={styles.valueLabel}>Стало</Text><Text style={styles.valueText}>{change.after}</Text>{change.afterSecondary ? <Text style={styles.valueSecondaryText}>{change.afterSecondary}</Text> : null}</View></View></View>;
}

function StateCard({ action, loading, onAction, text, title }: { action?: string; loading?: boolean; onAction?(): void; text?: string; title: string }) { return <View style={styles.stateCard}>{loading ? <ActivityIndicator color={colors.primary} /> : null}<Text style={styles.stateTitle}>{title}</Text>{text ? <Text style={styles.stateText}>{text}</Text> : null}{action ? <Pressable accessibilityRole="button" onPress={onAction} style={styles.retryButton}><Text style={styles.retryText}>{action}</Text></Pressable> : null}</View>; }
function HistoryError({ error, onRetry }: { error: Error; onRetry(): void }) {
  const apiError = error as Error & {
    code?: string;
    details?: { contentLength?: number };
    kind?: string;
  };
  const code = apiError.code;
  const kind = apiError.kind;
  const responseSize = apiError.details?.contentLength
    ? ` (${(apiError.details.contentLength / 1_000_000).toFixed(1)} МБ)`
    : '';
  const text = code === 'RESPONSE_TOO_LARGE'
    ? `Сервер повернув надто великий обсяг історії${responseSize}.`
    : code === 'REQUEST_ABORTED' || code === 'REQUEST_TIMEOUT' || kind === 'timeout'
      ? 'Сервер не відповів вчасно.'
      : kind === 'rate_limit'
        ? 'Сервер тимчасово обмежив кількість запитів.'
        : 'Сервер не зміг повернути історію замовлення.';
  return <View style={styles.inlineState}><Text style={styles.stateTitle}>Не вдалося завантажити історію змін</Text><Text style={styles.stateText}>{text}</Text><Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}><Text style={styles.retryText}>Спробувати ще раз</Text></Pressable></View>;
}
function HistoryFooter({ hasItems, hasMore, loading, onRetry, retryError, visible }: { hasItems: boolean; hasMore: boolean; loading: boolean; onRetry(): void; retryError: Error | null; visible: boolean }) {
  if (!visible || !hasItems) return null;
  if (loading) {
    return <View style={styles.historyFooterSurface}><ActivityIndicator color={colors.primary} /><Text style={styles.historyFooter}>Завантажуємо наступні зміни…</Text></View>;
  }
  if (retryError) {
    return <View style={styles.historyFooterSurface}><Text style={styles.historyFooter}>Не вдалося завантажити наступні зміни.</Text><Pressable accessibilityRole="button" onPress={onRetry} style={styles.footerRetryButton}><Text style={styles.footerRetryText}>Спробувати ще раз</Text></Pressable></View>;
  }
  if (hasMore) return <View style={styles.historyFooterSurface} />;
  return <View style={styles.historyFooterSurface}><Text style={styles.historyFooter}>Усі зміни замовлення збережено в історії.</Text></View>;
}
function EmptyHistory() { return <View style={styles.inlineState}><Text style={styles.stateTitle}>Історія змін порожня</Text><Text style={styles.stateText}>Оновіть сторінку або повторіть спробу пізніше.</Text></View>; }

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas }, screen: { flex: 1 }, content: { padding: 14, paddingBottom: 28 }, headerContent: { gap: 14 },
  header: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 14, backgroundColor: colors.surface, ...shadows.card }, backText: { color: colors.primary, fontSize: 37, fontWeight: '400', lineHeight: 39 }, headerCenter: { position: 'absolute', left: 54, right: 54, alignItems: 'center' }, headerTitle: { color: colors.text, fontSize: 16, fontWeight: '800' }, headerSubtitle: { marginTop: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600' }, headerSpacer: { width: 44 },
  summaryCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 18, backgroundColor: colors.surface, padding: 14, ...shadows.card }, summaryIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14 }, summaryUrgent: { backgroundColor: colors.dangerSoft }, summaryPlanned: { backgroundColor: colors.primarySoft }, summaryCopy: { flex: 1, minWidth: 0 }, summaryNumber: { color: colors.text, fontSize: 17, fontWeight: '800' }, summaryBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 }, badge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4 }, badgeText: { fontSize: 11, fontWeight: '800' }, summaryCreated: { marginTop: 9, color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  historySurface: { borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 18, backgroundColor: colors.surface, padding: 12, ...shadows.card }, historySurfaceOpen: { borderBottomWidth: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 0 }, historyToolbar: { paddingBottom: 12 }, historyInfo: { flexDirection: 'row', alignItems: 'center', gap: 7 }, historyInfoText: { flex: 1, color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  historyEventSurface: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.borderSubtle, backgroundColor: colors.surface, paddingHorizontal: 12, paddingBottom: 10 }, historyFooterSurface: { alignItems: 'center', borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: colors.borderSubtle, borderBottomLeftRadius: 18, borderBottomRightRadius: 18, backgroundColor: colors.surface, gap: 8, paddingHorizontal: 12, paddingBottom: 12 }, footerRetryButton: { borderRadius: 8, borderWidth: 1, borderColor: colors.primary, paddingHorizontal: 10, paddingVertical: 6 }, footerRetryText: { color: colors.primary, fontSize: 11, fontWeight: '800' }, timelineEvent: { flexDirection: 'row', alignItems: 'stretch' }, timelineContent: { flex: 1, minWidth: 0, gap: 6 }, timelineDate: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 8 }, timelineDay: { color: colors.textMuted, fontSize: 11, fontWeight: '800' }, timelineTime: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' }, timelineRail: { width: 18, alignItems: 'center' }, timelineDot: { width: 8, height: 8, borderRadius: 99, marginTop: 8 }, timelineLine: { position: 'absolute', top: 16, bottom: -18, width: 1, backgroundColor: colors.border }, eventCard: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 15, backgroundColor: colors.surface, padding: 11 }, eventHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 }, eventIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 11 }, eventCopy: { flex: 1, minWidth: 0 }, eventTitle: { color: colors.text, fontSize: 13, fontWeight: '800', lineHeight: 17 }, eventActor: { marginTop: 2, color: colors.textMuted, fontSize: 11, fontWeight: '700' }, currentBadge: { borderRadius: 7, backgroundColor: colors.infoSoft, paddingHorizontal: 7, paddingVertical: 4 }, currentBadgeText: { color: colors.info, fontSize: 9, fontWeight: '800' }, creationText: { marginTop: 12, color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  changeBlock: { marginTop: 11, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 11, backgroundColor: colors.surfaceMuted, padding: 9 }, changeLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' }, changeValues: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 7 }, changeValue: { flex: 1, minWidth: 0 }, valueLabel: { color: colors.textMuted, fontSize: 9, fontWeight: '700' }, valueText: { marginTop: 3, color: colors.textSecondary, fontSize: 11, fontWeight: '800', lineHeight: 16 }, valueSecondaryText: { marginTop: 1, color: colors.textMuted, fontSize: 10, fontWeight: '600', lineHeight: 14 }, changeArrow: { color: colors.textMuted, fontSize: 17 }, reasonBlock: { marginTop: 10, borderLeftWidth: 3, borderColor: colors.warningAccent, paddingLeft: 8 }, reasonLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '800' }, reasonText: { marginTop: 3, color: colors.textSecondary, fontSize: 11, fontWeight: '700', lineHeight: 16 }, historyFooter: { marginTop: 12, color: colors.textMuted, fontSize: 10, fontWeight: '600', textAlign: 'center' },
  stateCard: { alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 18, backgroundColor: colors.surface, padding: 20, ...shadows.card }, inlineState: { alignItems: 'center', gap: 8, paddingVertical: 20 }, stateTitle: { color: colors.text, fontSize: 14, fontWeight: '800', textAlign: 'center' }, stateText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, textAlign: 'center' }, retryButton: { borderRadius: 10, backgroundColor: colors.primary, paddingHorizontal: 13, paddingVertical: 8 }, retryText: { color: colors.onPrimary, fontSize: 11, fontWeight: '800' },
});
