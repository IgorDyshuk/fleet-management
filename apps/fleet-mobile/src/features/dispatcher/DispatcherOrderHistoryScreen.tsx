import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { DriverModal } from '@/features/driver/components/DriverModal';
import type { OrderDetail, OrderHistoryEntry } from '@/services/orders/ordersModel';
import { useAppServices } from '@/state/AppServicesProvider';

import {
  filterOrderHistory,
  getHistoryDateLabel,
  getOrderHistoryEventTitle,
  getOrderHistoryTone,
  orderHistoryFilterOptions,
  presentOrderHistoryChange,
  type OrderHistoryFilter,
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
  history: OrderHistoryEntry[];
  historyError: Error | null;
  order: OrderDetail | null;
  status: 'error' | 'loading' | 'not_found' | 'refreshing' | 'success';
};

export function DispatcherOrderHistoryScreen() {
  const { ordersService } = useAppServices();
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const [state, setState] = useState<ScreenState>({
    error: null,
    history: [],
    historyError: null,
    order: null,
    status: 'loading',
  });
  const [filter, setFilter] = useState<OrderHistoryFilter>('all');
  const [pendingFilter, setPendingFilter] = useState<OrderHistoryFilter>('all');
  const [filterVisible, setFilterVisible] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (!id) {
      setState({ error: null, history: [], historyError: null, order: null, status: 'not_found' });
      return;
    }
    setState((current) => ({ ...current, error: null, status: refresh ? 'refreshing' : 'loading' }));
    const [orderResult, historyResult] = await Promise.allSettled([
      ordersService.getOrder(id),
      ordersService.listOrderHistory(id),
    ]);
    if (orderResult.status === 'rejected') {
      if ((orderResult.reason as { code?: string })?.code === 'ORDER_NOT_FOUND') {
        setState({ error: null, history: [], historyError: null, order: null, status: 'not_found' });
        return;
      }
      setState((current) => ({
        ...current,
        error: orderResult.reason instanceof Error ? orderResult.reason : new Error('Unknown error'),
        status: 'error',
      }));
      return;
    }
    setState({
      error: null,
      history: historyResult.status === 'fulfilled' ? historyResult.value : [],
      historyError:
        historyResult.status === 'rejected'
          ? historyResult.reason instanceof Error
            ? historyResult.reason
            : new Error('Unknown error')
          : null,
      order: orderResult.value,
      status: 'success',
    });
  }, [id, ordersService]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const history = useMemo(() => filterOrderHistory(state.history, filter), [filter, state.history]);
  const goBack = useCallback(() => router.back(), []);
  const openFilters = useCallback(() => {
    setPendingFilter(filter);
    setFilterVisible(true);
  }, [filter]);
  const closeFilters = useCallback(() => setFilterVisible(false), []);
  const applyFilters = useCallback(() => {
    setFilter(pendingFilter);
    setFilterVisible(false);
  }, [pendingFilter]);
  const resetFilters = useCallback(() => setPendingFilter('all'), []);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.screen}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl onRefresh={() => void load(true)} refreshing={state.status === 'refreshing'} tintColor={colors.primary} />}
          showsVerticalScrollIndicator={false}
        >
          <HistoryHeader orderNumber={state.order?.orderNumber} onBack={goBack} />
          {state.status === 'loading' ? <StateCard loading title="Завантажуємо історію змін…" /> : null}
          {state.status === 'not_found' ? <StateCard action="Повернутися назад" onAction={goBack} title="Замовлення не знайдено" text="Можливо, воно більше недоступне." /> : null}
          {state.status === 'error' ? <StateCard action="Спробувати ще раз" onAction={() => void load()} title="Не вдалося завантажити історію змін" text="Спробуйте повторити запит." /> : null}
          {state.status === 'success' && state.order ? (
            <>
              <OrderSummary order={state.order} />
              <View style={styles.historySurface}>
                <View style={styles.historyToolbar}>
                  <View style={styles.historyInfo}>
                    <SymbolView name={{ android: 'verified_user', ios: 'checkmark.shield', web: 'verified_user' }} size={18} tintColor={colors.textMuted} />
                    <Text style={styles.historyInfoText}>Усі зміни зберігаються в системі</Text>
                  </View>
                  <Pressable accessibilityLabel="Фільтри історії" accessibilityRole="button" onPress={openFilters} style={styles.filterButton}>
                    <SymbolView name={{ android: 'tune', ios: 'slider.horizontal.3', web: 'tune' }} size={16} tintColor={colors.primary} />
                    <Text style={styles.filterButtonText}>Фільтри</Text>
                  </Pressable>
                </View>
                {state.historyError ? <HistoryError onRetry={() => void load()} /> : null}
                {!state.historyError && history.length === 0 ? <EmptyHistory filter={filter} /> : null}
                {!state.historyError ? <Timeline entries={history} currentVersion={state.order.version ?? 1} /> : null}
                {!state.historyError && state.history.length > 0 ? <Text style={styles.historyFooter}>Усі зміни замовлення збережено в історії.</Text> : null}
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
      <FilterSheet
        onApply={applyFilters}
        onClose={closeFilters}
        onReset={resetFilters}
        onSelect={setPendingFilter}
        selected={pendingFilter}
        visible={filterVisible}
      />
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

function Timeline({ currentVersion, entries }: { currentVersion: number; entries: readonly OrderHistoryEntry[] }) {
  return <View style={styles.timeline}>{entries.map((entry, index) => <TimelineEvent currentVersion={currentVersion} entry={entry} isLast={index === entries.length - 1} key={entry.id} />)}</View>;
}

function TimelineEvent({ currentVersion, entry, isLast }: { currentVersion: number; entry: OrderHistoryEntry; isLast: boolean }) {
  const tone = getOrderHistoryTone(entry);
  const changes = entry.changes.map(presentOrderHistoryChange).filter((change): change is NonNullable<typeof change> => change !== null);
  const title = getOrderHistoryEventTitle(entry);
  const current = entry.versionAfter === currentVersion;
  return <View accessibilityLabel={`${getHistoryDateLabel(entry.occurredAt)}, ${formatTime(entry.occurredAt)}. ${entry.actor.name}. ${title}.`} style={styles.timelineEvent}>
    <View style={styles.timelineDate}><Text style={styles.timelineDay}>{getHistoryDateLabel(entry.occurredAt)}</Text><Text style={styles.timelineTime}>{formatTime(entry.occurredAt)}</Text></View>
    <View style={styles.timelineRail}><View style={[styles.timelineDot, { backgroundColor: dispatcherBadgeColors[tone].foreground }]} />{!isLast ? <View style={styles.timelineLine} /> : null}</View>
    <View style={styles.eventCard}>
      <View style={styles.eventHeader}><View style={[styles.eventIcon, { backgroundColor: dispatcherBadgeColors[tone].background }]}><SymbolView name={entry.type === 'created' ? { android: 'note_add', ios: 'doc.badge.plus', web: 'note_add' } : entry.type === 'corrected' ? { android: 'edit_note', ios: 'pencil.and.list.clipboard', web: 'edit_note' } : { android: 'edit', ios: 'pencil', web: 'edit' }} size={19} tintColor={dispatcherBadgeColors[tone].foreground} /></View><View style={styles.eventCopy}><Text style={styles.eventTitle}>{title}</Text><Text style={styles.eventActor}>{entry.actor.name}</Text></View>{current ? <View accessibilityLabel="Поточна версія" style={styles.currentBadge}><Text style={styles.currentBadgeText}>Поточна версія</Text></View> : null}</View>
      {entry.type === 'created' ? <Text style={styles.creationText}>Початкові дані замовлення</Text> : null}
      {changes.map((change, index) => <ChangeBlock change={change} key={`${entry.id}-${index}`} />)}
      {entry.reason ? <View style={styles.reasonBlock}><Text style={styles.reasonLabel}>Причина коригування</Text><Text style={styles.reasonText}>{entry.reason}</Text></View> : null}
    </View>
  </View>;
}

function ChangeBlock({ change }: { change: NonNullable<ReturnType<typeof presentOrderHistoryChange>> }) {
  return <View style={styles.changeBlock}><Text style={styles.changeLabel}>Змінено поле «{change.label}»</Text><View style={styles.changeValues}><View style={styles.changeValue}><Text style={styles.valueLabel}>Було</Text><Text style={styles.valueText}>{change.before}</Text></View><Text accessibilityElementsHidden style={styles.changeArrow}>→</Text><View style={styles.changeValue}><Text style={styles.valueLabel}>Стало</Text><Text style={styles.valueText}>{change.after}</Text></View></View></View>;
}

function StateCard({ action, loading, onAction, text, title }: { action?: string; loading?: boolean; onAction?(): void; text?: string; title: string }) { return <View style={styles.stateCard}>{loading ? <ActivityIndicator color={colors.primary} /> : null}<Text style={styles.stateTitle}>{title}</Text>{text ? <Text style={styles.stateText}>{text}</Text> : null}{action ? <Pressable accessibilityRole="button" onPress={onAction} style={styles.retryButton}><Text style={styles.retryText}>{action}</Text></Pressable> : null}</View>; }
function HistoryError({ onRetry }: { onRetry(): void }) { return <View style={styles.inlineState}><Text style={styles.stateTitle}>Не вдалося завантажити історію змін</Text><Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}><Text style={styles.retryText}>Спробувати ще раз</Text></Pressable></View>; }
function EmptyHistory({ filter }: { filter: OrderHistoryFilter }) { return <View style={styles.inlineState}><Text style={styles.stateTitle}>{filter === 'all' ? 'Історія змін порожня' : 'За цим фільтром змін немає'}</Text><Text style={styles.stateText}>Змініть вибраний фільтр або оновіть сторінку.</Text></View>; }

function FilterSheet({ onApply, onClose, onReset, onSelect, selected, visible }: { onApply(): void; onClose(): void; onReset(): void; onSelect(value: OrderHistoryFilter): void; selected: OrderHistoryFilter; visible: boolean }) {
  return <DriverModal footer={<View style={styles.filterFooter}><ActionButton onPress={onApply}>Застосувати</ActionButton><ActionButton onPress={onReset} variant="secondary">Скинути</ActionButton></View>} onClose={onClose} title="Фільтри" visible={visible}>
    <Text style={styles.filterDescription}>Тип запису</Text>
    <View style={styles.filterOptions}>{orderHistoryFilterOptions.map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: selected === option.value }} key={option.value} onPress={() => onSelect(option.value)} style={[styles.filterOption, selected === option.value && styles.filterOptionSelected]}><Text style={[styles.filterOptionText, selected === option.value && styles.filterOptionTextSelected]}>{option.label}</Text><Text style={styles.filterMark}>{selected === option.value ? '✓' : ''}</Text></Pressable>)}</View>
  </DriverModal>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas }, screen: { flex: 1 }, content: { padding: 14, paddingBottom: 28, gap: 14 },
  header: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 14, backgroundColor: colors.surface, ...shadows.card }, backText: { color: colors.primary, fontSize: 37, fontWeight: '400', lineHeight: 39 }, headerCenter: { position: 'absolute', left: 54, right: 54, alignItems: 'center' }, headerTitle: { color: colors.text, fontSize: 16, fontWeight: '800' }, headerSubtitle: { marginTop: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600' }, headerSpacer: { width: 44 },
  summaryCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 18, backgroundColor: colors.surface, padding: 14, ...shadows.card }, summaryIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14 }, summaryUrgent: { backgroundColor: colors.dangerSoft }, summaryPlanned: { backgroundColor: colors.primarySoft }, summaryCopy: { flex: 1, minWidth: 0 }, summaryNumber: { color: colors.text, fontSize: 17, fontWeight: '800' }, summaryBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 }, badge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4 }, badgeText: { fontSize: 11, fontWeight: '800' }, summaryCreated: { marginTop: 9, color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  historySurface: { borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 18, backgroundColor: colors.surface, padding: 12, ...shadows.card }, historyToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingBottom: 12 }, historyInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 }, historyInfoText: { flex: 1, color: colors.textSecondary, fontSize: 11, fontWeight: '700' }, filterButton: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 10, backgroundColor: colors.surfaceMuted, paddingHorizontal: 9, paddingVertical: 7 }, filterButtonText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  timeline: { gap: 10 }, timelineEvent: { flexDirection: 'row', alignItems: 'stretch' }, timelineDate: { width: 62, paddingTop: 10 }, timelineDay: { color: colors.textMuted, fontSize: 10, fontWeight: '800' }, timelineTime: { marginTop: 3, color: colors.textSecondary, fontSize: 11, fontWeight: '700' }, timelineRail: { width: 18, alignItems: 'center' }, timelineDot: { width: 8, height: 8, borderRadius: 99, marginTop: 16 }, timelineLine: { position: 'absolute', top: 25, bottom: -18, width: 1, backgroundColor: colors.border }, eventCard: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 15, backgroundColor: colors.surface, padding: 11 }, eventHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 }, eventIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 11 }, eventCopy: { flex: 1, minWidth: 0 }, eventTitle: { color: colors.text, fontSize: 13, fontWeight: '800', lineHeight: 17 }, eventActor: { marginTop: 2, color: colors.textMuted, fontSize: 11, fontWeight: '700' }, currentBadge: { borderRadius: 7, backgroundColor: colors.infoSoft, paddingHorizontal: 7, paddingVertical: 4 }, currentBadgeText: { color: colors.info, fontSize: 9, fontWeight: '800' }, creationText: { marginTop: 12, color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  changeBlock: { marginTop: 11, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 11, backgroundColor: colors.surfaceMuted, padding: 9 }, changeLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' }, changeValues: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 7 }, changeValue: { flex: 1, minWidth: 0 }, valueLabel: { color: colors.textMuted, fontSize: 9, fontWeight: '700' }, valueText: { marginTop: 3, color: colors.textSecondary, fontSize: 11, fontWeight: '800', lineHeight: 16 }, changeArrow: { color: colors.textMuted, fontSize: 17 }, reasonBlock: { marginTop: 10, borderLeftWidth: 3, borderColor: colors.warningAccent, paddingLeft: 8 }, reasonLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '800' }, reasonText: { marginTop: 3, color: colors.textSecondary, fontSize: 11, fontWeight: '700', lineHeight: 16 }, historyFooter: { marginTop: 12, color: colors.textMuted, fontSize: 10, fontWeight: '600', textAlign: 'center' },
  stateCard: { alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 18, backgroundColor: colors.surface, padding: 20, ...shadows.card }, inlineState: { alignItems: 'center', gap: 8, paddingVertical: 20 }, stateTitle: { color: colors.text, fontSize: 14, fontWeight: '800', textAlign: 'center' }, stateText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, textAlign: 'center' }, retryButton: { borderRadius: 10, backgroundColor: colors.primary, paddingHorizontal: 13, paddingVertical: 8 }, retryText: { color: colors.onPrimary, fontSize: 11, fontWeight: '800' },
  filterFooter: { gap: 9 }, filterDescription: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' }, filterOptions: { marginTop: 12, gap: 8 }, filterOption: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 13, backgroundColor: colors.surface, paddingHorizontal: 13 }, filterOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter }, filterOptionText: { color: colors.text, fontSize: 14, fontWeight: '800' }, filterOptionTextSelected: { color: colors.primary }, filterMark: { color: colors.primary, fontSize: 16, fontWeight: '800' },
});
