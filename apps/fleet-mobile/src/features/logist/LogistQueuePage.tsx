import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { OrderListItem } from '@/services/orders/ordersModel';
import { colors, shadows } from '@/constants/theme';
import { useAppServices } from '@/state/AppServicesProvider';

import {
  filterLogistQueueGroups,
  getLogistQueueCount,
  groupLogistQueueOrders,
  type LogistQueueAttentionItem,
  type LogistQueueFilter,
} from './logistQueueModel';
import {
  getAttentionAccessibilityText,
  getAttentionPresentation,
  getSynchronizedActiveAttentionReasons,
} from './logistAttentionModel';
import { useLogistQueue } from './useLogistQueue';

const operationLabels = {
  cemetery_procession: 'Процесія на кладовище',
  cremation_transit: 'Транзит на кремацію',
  home_carry_out: 'Винос з дому',
  mortuary_pickup: 'Забір у морг',
} as const;

const classLabels = {
  standard: 'Стандарт',
  vip: 'VIP',
} as const;

const attentionLabels: Record<LogistQueueAttentionItem['reason'], string> = {
  assignment_conflict: 'Конфлікт графіка',
  driver_confirmation_timeout: 'Без відповіді',
  driver_rejected: 'Водій відмовив',
  driver_not_confirmed: 'Без відповіді',
  overdue: 'Подача минула',
  manual_attention: 'Нове призначення',
  order_changed: 'Зміни замовлення',
  pickup_overdue: 'Подача минула',
  pickup_soon: 'Скоро подача',
  resource_unavailable: 'Борт недоступний',
  scheduled_soon: 'Скоро подача',
};

const queueFilters: readonly {
  label: string;
  value: LogistQueueFilter;
}[] = [
  { label: 'Усі', value: 'all' },
  { label: 'Потребують уваги', value: 'attention' },
  { label: 'Термінові', value: 'urgent' },
  { label: 'Планові', value: 'planned' },
];

interface QueueListItem {
  attention?: LogistQueueAttentionItem;
  order: OrderListItem;
  tone: 'attention' | 'planned' | 'urgent';
}

interface QueueListSection {
  data: QueueListItem[];
  description: string;
  key: string;
  title: string;
  tone: QueueListItem['tone'];
}

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    day: '2-digit',
    month: 'short',
    timeZone: 'Europe/Kyiv',
  }).format(new Date(value));

const formatTime = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kyiv',
  }).format(new Date(value));

export function LogistQueuePage() {
  const { ordersService } = useAppServices();
  const queue = useLogistQueue(ordersService);
  const [query, setQuery] = useState('');
  const [selectedFilter, setSelectedFilter] =
    useState<LogistQueueFilter>('all');
  const filtersScrollRef = useRef<ScrollView>(null);
  const listRef = useRef<SectionList<QueueListItem, QueueListSection>>(null);
  const filterLayouts = useRef<
    Partial<Record<LogistQueueFilter, { width: number; x: number }>>
  >({});
  const allGroups = useMemo(
    () => groupLogistQueueOrders(queue.orders, query),
    [query, queue.orders],
  );
  const groups = useMemo(
    () => filterLogistQueueGroups(allGroups, selectedFilter),
    [allGroups, selectedFilter],
  );
  const queueCount = getLogistQueueCount(groups);
  const totalQueueCount = getLogistQueueCount(allGroups);
  const isInitialLoading =
    (queue.status === 'idle' || queue.status === 'loading') &&
    queue.orders.length === 0;
  const hasVisibleOrders = queueCount > 0;
  const sections = useMemo<QueueListSection[]>(() => [
    {
      data: groups.attention.map((attention) => ({
        attention,
        order: attention.order,
        tone: 'attention' as const,
      })),
      description: 'Ситуації, де рішення потрібне першочергово',
      key: 'attention',
      title: 'Потребують уваги',
      tone: 'attention' as const,
    },
    {
      data: groups.urgent.map((order) => ({ order, tone: 'urgent' as const })),
      description: 'Нові термінові замовлення без призначення',
      key: 'urgent',
      title: 'Термінові',
      tone: 'urgent' as const,
    },
    {
      data: groups.planned.map((order) => ({ order, tone: 'planned' as const })),
      description: 'Від найближчої дати подачі',
      key: 'planned',
      title: 'Планові',
      tone: 'planned' as const,
    },
  ].filter((section) => section.data.length > 0), [groups]);

  useEffect(() => {
    if (sections.length > 0) {
      listRef.current?.scrollToLocation({
        animated: false,
        itemIndex: 0,
        sectionIndex: 0,
        viewOffset: 0,
      });
    }
  }, [query, sections.length, selectedFilter]);

  return (
    <SectionList
      contentContainerStyle={styles.content}
      initialNumToRender={8}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(item) => `${item.tone}:${item.order.id}`}
      ListFooterComponent={queue.status === 'error' && queue.orders.length > 0 ? (
        <Text style={styles.staleWarning}>
          Не вдалося оновити чергу. Показано останні доступні дані.
        </Text>
      ) : null}
      ListHeaderComponent={<>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Черга</Text>
            <Text style={styles.subtitle}>
              {queueCount === 1
                ? '1 замовлення потребує дії'
                : `${queueCount} замовлень потребують дії`}
            </Text>
          </View>
          <View style={styles.counter}>
            <Text style={styles.counterValue}>{queueCount}</Text>
          </View>
        </View>

        <View style={styles.searchField}>
          <SymbolView
            fallback={<Text style={styles.searchFallback}>⌕</Text>}
            name={{ android: 'search', ios: 'magnifyingglass', web: 'search' }}
            size={17}
            tintColor={colors.textSecondary}
          />
          <TextInput
            accessibilityLabel="Пошук у черзі"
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
          accessibilityLabel="Фільтри черги"
          contentContainerStyle={styles.filtersContent}
          horizontal
          keyboardShouldPersistTaps="handled"
          ref={filtersScrollRef}
          showsHorizontalScrollIndicator={false}
          style={styles.filtersScroll}
        >
          {queueFilters.map((filter) => {
            const selected = selectedFilter === filter.value;
            const count = filter.value === 'all'
              ? totalQueueCount
              : allGroups[filter.value].length;
            return (
              <Pressable
                accessibilityLabel={`Фільтр ${filter.label}, ${count}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                key={filter.value}
                onLayout={(event) => {
                  filterLayouts.current[filter.value] = {
                    width: event.nativeEvent.layout.width,
                    x: event.nativeEvent.layout.x,
                  };
                }}
                onPress={() => {
                  setSelectedFilter(filter.value);
                  const layout = filterLayouts.current[filter.value];
                  if (layout) {
                    filtersScrollRef.current?.scrollTo({
                      animated: true,
                      x: Math.max(0, layout.x - 12),
                    });
                  }
                }}
                style={({ pressed }) => [
                  styles.filterChip,
                  selected && styles.filterChipSelected,
                  pressed && styles.filterChipPressed,
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.filterLabel, selected && styles.filterLabelSelected]}
                >
                  {filter.label}
                </Text>
                <View style={[styles.filterCount, selected && styles.filterCountSelected]}>
                  <Text style={[
                    styles.filterCountText,
                    selected && styles.filterCountTextSelected,
                  ]}>
                    {count}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {isInitialLoading ? <QueueLoading /> : null}
        {queue.status === 'error' && queue.orders.length === 0 ? (
          <QueueError onRetry={() => void queue.refresh()} />
        ) : null}
        {!isInitialLoading && queue.status !== 'error' && !hasVisibleOrders ? (
          <QueueEmpty filter={selectedFilter} hasQuery={query.trim().length > 0} />
        ) : null}
      </>}
      maxToRenderPerBatch={8}
      ref={listRef}
      refreshControl={
        <RefreshControl
          onRefresh={() => void queue.refresh()}
          refreshing={queue.status === 'refreshing'}
          tintColor={colors.primary}
        />
      }
      renderItem={({ item }) => (
        <QueueOrderCard attention={item.attention} order={item.order} tone={item.tone} />
      )}
      renderSectionHeader={({ section }) => (
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <View style={[
              styles.sectionCount,
              section.tone === 'attention' && styles.sectionCountAttention,
              section.tone === 'urgent' && styles.sectionCountUrgent,
            ]}>
              <Text style={[
                styles.sectionCountText,
                section.tone === 'attention' && styles.sectionCountTextAttention,
                section.tone === 'urgent' && styles.sectionCountTextUrgent,
              ]}>
                {section.data.length}
              </Text>
            </View>
          </View>
          <Text style={styles.sectionDescription}>{section.description}</Text>
        </View>
      )}
      sections={sections}
      showsVerticalScrollIndicator={false}
      stickySectionHeadersEnabled={false}
      windowSize={7}
    />
  );
}

function QueueOrderCard({
  attention,
  order,
  tone,
}: {
  attention?: LogistQueueAttentionItem;
  order: OrderListItem;
  tone: 'attention' | 'planned' | 'urgent';
}) {
  const categoryLabel = attention
    ? attention.attentionReason
      ? getAttentionPresentation(attention.attentionReason).shortLabel
      : attentionLabels[attention.reason]
    : tone === 'urgent'
      ? 'Терміново'
      : 'Планово';
  const priorityLabel = order.priority === 'urgent' ? 'Терміново' : 'Планово';
  const attentionDescription = attention?.attentionReason
    ? getAttentionPresentation(attention.attentionReason).description
    : categoryLabel;
  const attentionAccessibility = attention
    ? getAttentionAccessibilityText(getSynchronizedActiveAttentionReasons(order))
    : null;

  return (
    <Pressable
      accessibilityLabel={`${order.orderNumber}, ${tone === 'attention' ? `${attentionAccessibility || attentionDescription}, ${priorityLabel}, ` : `${categoryLabel}, `}${classLabels[order.serviceClass]}, ${formatDate(order.scheduledAt)}, ${formatTime(order.scheduledAt)}`}
      accessible
      accessibilityRole="button"
      onPress={() => router.push(`/(app)/logist/orders/${order.id}`)}
      style={({ pressed }) => [
        styles.orderCard,
        tone === 'attention' && styles.orderCardAttention,
        tone === 'urgent' && styles.orderCardUrgent,
        tone === 'planned' && styles.orderCardPlanned,
        pressed && styles.orderCardPressed,
      ]}
    >
      <View style={styles.orderTopRow}>
        <View style={styles.orderNumberBlock}>
          <Text numberOfLines={1} style={styles.orderNumber}>{order.orderNumber}</Text>
          <View style={styles.orderBadges}>
            <View
              style={[
                styles.badge,
                tone === 'attention'
                  ? styles.badgeAttention
                  : tone === 'urgent'
                    ? styles.badgeUrgent
                    : styles.badgePlanned,
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  tone === 'attention'
                    ? styles.badgeTextAttention
                    : tone === 'urgent'
                      ? styles.badgeTextUrgent
                      : styles.badgeTextPlanned,
                ]}
              >
                {categoryLabel}
              </Text>
            </View>
            {tone === 'attention' ? (
              <View
                style={[
                  styles.badge,
                  order.priority === 'urgent' ? styles.badgeUrgent : styles.badgePlanned,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    order.priority === 'urgent' ? styles.badgeTextUrgent : styles.badgeTextPlanned,
                  ]}
                >
                  {priorityLabel}
                </Text>
              </View>
            ) : null}
            <View
              style={[
                styles.badge,
                order.serviceClass === 'vip'
                  ? styles.badgeVip
                  : styles.badgeStandard,
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  order.serviceClass === 'vip'
                    ? styles.badgeTextVip
                    : styles.badgeTextStandard,
                ]}
              >
                {classLabels[order.serviceClass]}
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.schedule}>
          <Text numberOfLines={1} style={styles.scheduleDate}>{formatDate(order.scheduledAt)}</Text>
          <Text
            numberOfLines={1}
            style={[
              styles.scheduleTime,
              tone === 'attention' && styles.scheduleTimeAttention,
              tone === 'urgent' && styles.scheduleTimeUrgent,
              tone === 'planned' && styles.scheduleTimePlanned,
            ]}
          >
            {formatTime(order.scheduledAt)}
          </Text>
        </View>
      </View>

      <View style={styles.route}>
        <View style={styles.routeMarkers}>
          <View style={styles.pickupDot} />
          <View style={styles.routeLine} />
          <View style={styles.destinationDot} />
        </View>
        <View style={styles.routeCopy}>
          <Text numberOfLines={2} style={styles.address}>
            {order.pickupAddress}
          </Text>
          <Text numberOfLines={2} style={styles.address}>
            {order.destinationAddress}
          </Text>
        </View>
      </View>

      <View style={styles.orderFooter}>
        <SymbolView
          fallback={<Text style={styles.operationFallback}>◆</Text>}
          name={{ android: 'assignment', ios: 'doc.text', web: 'assignment' }}
          size={15}
          tintColor={colors.textMuted}
        />
        <Text style={styles.operationText}>
          {operationLabels[order.operationType]}
        </Text>
      </View>
    </Pressable>
  );
}

function QueueLoading() {
  return (
    <View style={styles.stateCard}>
      <ActivityIndicator color={colors.primary} />
      <Text style={styles.stateTitle}>Завантажуємо чергу</Text>
    </View>
  );
}

function QueueError({ onRetry }: { onRetry(): void }) {
  return (
    <View style={[styles.stateCard, styles.errorCard]}>
      <Text style={styles.stateTitle}>Не вдалося завантажити чергу</Text>
      <Text style={styles.stateText}>
        Перевірте з’єднання та спробуйте ще раз.
      </Text>
      <Text accessibilityRole="button" onPress={onRetry} style={styles.retry}>
        Повторити
      </Text>
    </View>
  );
}

function QueueEmpty({
  filter,
  hasQuery,
}: {
  filter: LogistQueueFilter;
  hasQuery: boolean;
}) {
  return (
    <View style={styles.stateCard}>
      <Text style={styles.emptyIcon}>✓</Text>
      <Text style={styles.stateTitle}>
        {hasQuery
          ? 'Нічого не знайдено'
          : filter === 'all'
            ? 'Черга порожня'
            : 'У цьому фільтрі порожньо'}
      </Text>
      <Text style={styles.stateText}>
        {hasQuery
          ? 'Спробуйте змінити пошуковий запит.'
          : filter === 'all'
            ? 'Усі нові замовлення вже розподілено.'
            : 'Оберіть інший фільтр, щоб переглянути решту черги.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 22,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  eyebrow: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  title: {
    marginTop: 3,
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: 4,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  counter: {
    minWidth: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: colors.primary,
    ...shadows.card,
  },
  counterValue: { color: colors.onPrimary, fontSize: 20, fontWeight: '800' },
  searchField: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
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
  clearSearchFallback: {
    color: colors.textSecondary,
    fontSize: 18,
    fontWeight: '800',
  },
  filtersScroll: { flexGrow: 0 },
  filtersContent: {
    alignItems: 'center',
    gap: 7,
    paddingTop: 8,
    paddingBottom: 1,
    paddingHorizontal: 1,
  },
  filterChip: {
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
  filterChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  filterChipPressed: { opacity: 0.78 },
  filterLabel: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    flexShrink: 0,
  },
  filterLabelSelected: { color: colors.onPrimary },
  filterCount: {
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 5,
  },
  filterCountSelected: { backgroundColor: colors.primaryElevated },
  filterCountText: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '800',
  },
  filterCountTextSelected: { color: colors.onPrimary },
  section: { marginTop: 18 },
  sectionHeader: { marginTop: 18, marginBottom: 8, paddingHorizontal: 2 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '800' },
  sectionCount: {
    minWidth: 25,
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 7,
  },
  sectionCountAttention: { backgroundColor: colors.attentionAccentSoft },
  sectionCountUrgent: { backgroundColor: colors.dangerSoft },
  sectionCountText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  sectionCountTextAttention: { color: colors.attentionAccent },
  sectionCountTextUrgent: { color: colors.dangerStrong },
  sectionDescription: {
    marginTop: 3,
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
  },
  cardList: { gap: 8 },
  orderCard: {
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 19,
    backgroundColor: colors.surface,
    padding: 15,
    ...shadows.card,
  },
  orderCardAttention: {
    borderColor: colors.attentionAccent,
    backgroundColor: colors.surface,
  },
  orderCardUrgent: { borderColor: colors.danger },
  orderCardPlanned: { borderColor: colors.primaryText },
  orderCardPressed: { opacity: 0.84 },
  orderTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  orderNumberBlock: { flex: 1, minWidth: 0 },
  orderNumber: { color: colors.text, fontSize: 16, fontWeight: '800' },
  orderBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 },
  badge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4 },
  badgeAttention: { backgroundColor: colors.attentionAccentSoft },
  badgeUrgent: { backgroundColor: colors.dangerSoft },
  badgePlanned: { backgroundColor: colors.primarySoft },
  badgeVip: { backgroundColor: colors.vipSoft },
  badgeStandard: { backgroundColor: colors.surfaceMuted },
  badgeText: { fontSize: 10, fontWeight: '800' },
  badgeTextAttention: { color: colors.attentionAccent },
  badgeTextUrgent: { color: colors.dangerStrong },
  badgeTextPlanned: { color: colors.primary },
  badgeTextVip: { color: colors.vipText },
  badgeTextStandard: { color: colors.textSecondary },
  schedule: { alignItems: 'flex-end', flexShrink: 0, minWidth: 84 },
  scheduleDate: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  scheduleTime: {
    marginTop: 2,
    fontSize: 15,
    fontWeight: '800',
  },
  scheduleTimeAttention: { color: colors.attentionAccent },
  scheduleTimeUrgent: { color: colors.dangerStrong },
  scheduleTimePlanned: { color: colors.primaryText },
  route: { flexDirection: 'row', gap: 10, marginTop: 15 },
  routeMarkers: { width: 11, alignItems: 'center', paddingTop: 5 },
  pickupDot: { width: 9, height: 9, borderRadius: 99, backgroundColor: colors.successDot },
  routeLine: { width: 2, flex: 1, minHeight: 22, marginVertical: 3, backgroundColor: colors.border },
  destinationDot: { width: 9, height: 9, borderRadius: 3, backgroundColor: colors.routeDestination },
  routeCopy: { flex: 1, gap: 13 },
  address: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  orderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: 11,
  },
  operationFallback: { color: colors.textMuted, fontSize: 12 },
  operationText: { flex: 1, color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  stateCard: {
    alignItems: 'center',
    gap: 8,
    marginTop: 24,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 19,
    backgroundColor: colors.surface,
    padding: 24,
    ...shadows.card,
  },
  errorCard: { borderColor: colors.dangerBorder, backgroundColor: colors.dangerSurface },
  stateTitle: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  stateText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  retry: {
    marginTop: 2,
    borderRadius: 10,
    backgroundColor: colors.primary,
    color: colors.onPrimary,
    fontSize: 12,
    fontWeight: '800',
    overflow: 'hidden',
    paddingHorizontal: 15,
    paddingVertical: 9,
  },
  emptyIcon: { color: colors.success, fontSize: 24, fontWeight: '800' },
  staleWarning: {
    marginTop: 16,
    borderRadius: 12,
    backgroundColor: colors.warningSoft,
    color: colors.warning,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
    padding: 12,
  },
});
