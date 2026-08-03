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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import type { OrderDetail } from '@/services/orders/ordersModel';
import { useFleet } from '@/state/FleetProvider';
import { useOrders } from '@/state/OrdersProvider';

import {
  buildLogistVehicleCandidates,
  type LogistVehicleCandidate,
  type LogistVehicleCandidateAvailability,
} from './logistVehicleCandidatesModel';

type ScreenState =
  | { order: OrderDetail | null; status: 'loading' | 'not_found'; error: null }
  | { order: OrderDetail; status: 'success'; error: null }
  | { order: OrderDetail | null; status: 'error'; error: Error };

const availabilityCopy: Record<
  LogistVehicleCandidateAvailability,
  { label: string; text: string }
> = {
  available: { label: 'Доступний', text: 'Можна обрати для призначення' },
  unavailable: { label: 'Недоступний', text: 'Цей борт не можна обрати' },
  warning: { label: 'З попередженням', text: 'Потрібна перевірка графіка' },
};

const technicalStatusCopy = {
  inactive: 'Неактивний',
  ready: 'Готовий',
  repair: 'Ремонт',
  sanitation: 'Обробка',
} as const;

const operationLabels = {
  cemetery_procession: 'Процесія на кладовище',
  cremation_transit: 'Транзит на кремацію',
  home_carry_out: 'Винос з дому',
  mortuary_pickup: 'Забір у морг',
} as const;

export function LogistVehicleCandidatesScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { ensureLoaded, getOrder, orderIds, ordersById } = useOrders();
  const { isReady, refresh: refreshFleet, shifts, users, vehicles } = useFleet();
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [state, setState] = useState<ScreenState>({
    error: null,
    order: null,
    status: 'loading',
  });

  const load = useCallback(async () => {
    if (!id) {
      setState({ error: null, order: null, status: 'not_found' });
      return;
    }

    setState((current) => ({
      error: null,
      order: current.order,
      status: 'loading',
    }));
    try {
      const [order] = await Promise.all([getOrder(id), ensureLoaded()]);
      setState({ error: null, order, status: 'success' });
    } catch (cause) {
      if ((cause as { code?: string; kind?: string })?.code === 'ORDER_NOT_FOUND' || (cause as { kind?: string })?.kind === 'not_found') {
        setState({ error: null, order: null, status: 'not_found' });
        return;
      }
      setState({
        error: cause instanceof Error ? cause : new Error('Unknown order error'),
        order: null,
        status: 'error',
      });
    }
  }, [ensureLoaded, getOrder, id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const candidates = useMemo(
    () => state.order
      ? buildLogistVehicleCandidates({
          order: state.order,
          orders: orderIds.map((candidateId) => ordersById[candidateId]),
          shifts,
          users,
          vehicles,
        })
      : [],
    [orderIds, ordersById, shifts, state.order, users, vehicles],
  );
  const groupedCandidates = useMemo(
    () => ({
      available: candidates.filter((candidate) => candidate.availability === 'available'),
      unavailable: candidates.filter((candidate) => candidate.availability === 'unavailable'),
      warning: candidates.filter((candidate) => candidate.availability === 'warning'),
    }),
    [candidates],
  );
  const refresh = useCallback(async () => {
    await Promise.all([load(), refreshFleet()]);
  }, [load, refreshFleet]);

  const goBack = useCallback(() => router.back(), []);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 28 + insets.bottom }]}
        refreshControl={<RefreshControl onRefresh={() => void refresh()} refreshing={state.status === 'loading' || !isReady} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable accessibilityLabel="Назад" accessibilityRole="button" hitSlop={8} onPress={goBack} style={styles.backButton}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>ЛОГІСТ</Text>
            <Text style={styles.title}>Призначити борт</Text>
            {state.order ? <Text style={styles.subtitle}>{state.order.orderNumber}</Text> : null}
          </View>
        </View>

        {state.status === 'loading' ? <StateCard loading title="Перевіряємо доступність бортів…" /> : null}
        {state.status === 'not_found' ? <StateCard action="Повернутися назад" onAction={goBack} title="Замовлення не знайдено" /> : null}
        {state.status === 'error' ? <StateCard action="Спробувати ще раз" onAction={() => void load()} title="Не вдалося завантажити замовлення" /> : null}
        {state.status === 'success' ? (
          <>
            <OrderContextCard order={state.order} />
            <View style={styles.notice}>
              <SymbolView name={{ android: 'info', ios: 'info.circle', web: 'info' }} size={18} tintColor={colors.info} />
              <Text style={styles.noticeText}>Оберіть борт для перегляду доступності. Саме призначення буде додано наступним етапом.</Text>
            </View>
            <CandidateSection candidates={groupedCandidates.available} selectedVehicleId={selectedVehicleId} title="Доступні" onSelect={setSelectedVehicleId} />
            <CandidateSection candidates={groupedCandidates.warning} selectedVehicleId={selectedVehicleId} title="Доступні з попередженням" onSelect={setSelectedVehicleId} />
            <CandidateSection candidates={groupedCandidates.unavailable} selectedVehicleId={selectedVehicleId} title="Недоступні" onSelect={setSelectedVehicleId} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrderContextCard({ order }: { order: OrderDetail }) {
  const attentionReason = order.attentionReasons?.find(
    (reason) => reason.resolvedAt === null,
  );

  return <View accessibilityLabel={`Дані замовлення: ${formatDateTime(order.scheduledAt)}, ${operationLabels[order.operationType]}`} style={styles.orderContextCard}>
    <View style={styles.contextTopRow}>
      <View>
        <Text style={styles.contextLabel}>Час подачі</Text>
        <Text style={styles.contextTime}>{formatDateTime(order.scheduledAt)}</Text>
      </View>
      <View style={styles.contextBadges}>
        <View style={[styles.contextBadge, order.priority === 'urgent' && styles.contextBadgeUrgent]}><Text style={[styles.contextBadgeText, order.priority === 'urgent' && styles.contextBadgeTextUrgent]}>{order.priority === 'urgent' ? 'Терміново' : 'Планово'}</Text></View>
        <View style={[styles.contextBadge, order.serviceClass === 'vip' && styles.contextBadgeVip]}><Text style={[styles.contextBadgeText, order.serviceClass === 'vip' && styles.contextBadgeTextVip]}>{order.serviceClass === 'vip' ? 'VIP' : 'Стандарт'}</Text></View>
      </View>
    </View>
    <Text style={styles.contextOperation}>{operationLabels[order.operationType]}</Text>
    <Text numberOfLines={1} style={styles.contextRoute}>{order.pickupAddress}</Text>
    <Text numberOfLines={1} style={styles.contextRoute}>→ {order.destinationAddress}</Text>
    {attentionReason ? <View style={styles.contextAttention}><Text style={styles.contextAttentionText}>{attentionReason.summary}</Text></View> : null}
  </View>;
}

function CandidateSection({ candidates, onSelect, selectedVehicleId, title }: { candidates: readonly LogistVehicleCandidate[]; onSelect(vehicleId: string): void; selectedVehicleId: string | null; title: string }) {
  if (candidates.length === 0) return null;
  return <View style={styles.section}><Text style={styles.sectionTitle}>{title}</Text><View style={styles.list}>{candidates.map((candidate) => <VehicleCandidateCard candidate={candidate} key={candidate.vehicle.id} onSelect={onSelect} selected={selectedVehicleId === candidate.vehicle.id} />)}</View></View>;
}

function VehicleCandidateCard({ candidate, onSelect, selected }: { candidate: LogistVehicleCandidate; onSelect(vehicleId: string): void; selected: boolean }) {
  const unavailable = candidate.availability === 'unavailable';
  const availability = availabilityCopy[candidate.availability];
  const relatedOrder = candidate.currentOrder ?? candidate.nextOrder;
  const relatedOrderLabel = candidate.currentOrder
    ? 'Виконується зараз'
    : 'Наступне замовлення';

  return <Pressable accessibilityLabel={`${candidate.vehicle.boardNumber}. ${availability.label}. ${candidate.reason ?? availability.text}`} accessibilityRole="button" accessibilityState={{ disabled: unavailable, selected }} disabled={unavailable} onPress={() => onSelect(candidate.vehicle.id)} style={({ pressed }) => [styles.candidateCard, unavailable && styles.candidateUnavailable, selected && styles.candidateSelected, pressed && !unavailable && styles.candidatePressed]}>
    <View style={styles.cardHeader}>
      <View style={styles.cardTitle}>
        <Text style={styles.boardNumber}>{candidate.vehicle.boardNumber}</Text>
        <Text style={styles.model}>{candidate.vehicle.model}</Text>
        <Text style={styles.vehicleCaption}>{candidate.vehicle.plateNumber} · {technicalStatusCopy[candidate.vehicle.operationalStatus]}</Text>
      </View>
      <View style={[styles.availabilityPill, candidate.availability === 'warning' && styles.warningPill, unavailable && styles.unavailablePill]}>
        <Text style={[styles.availabilityText, candidate.availability === 'warning' && styles.warningText, unavailable && styles.unavailableText]}>{availability.label}</Text>
      </View>
    </View>
    <View style={styles.driverRow}>
      <SymbolView name={{ android: 'person', ios: 'person', web: 'person' }} size={16} tintColor={colors.textMuted} />
      <View style={styles.driverCopy}>
        <Text style={styles.driverLabel}>Водій</Text>
        <Text style={styles.driverValue}>{candidate.currentDriver?.fullName ?? 'Активної зміни немає'}</Text>
      </View>
      {candidate.activeShift ? <Text style={styles.shiftTime}>з {formatTime(candidate.activeShift.startedAt)}</Text> : null}
    </View>
    {relatedOrder ? <View style={styles.orderPreview}>
      <Text style={styles.orderPreviewLabel}>{relatedOrderLabel}</Text>
      <Text style={styles.orderPreviewTitle}>{relatedOrder.orderNumber} · {formatTime(relatedOrder.scheduledAt)}</Text>
      <Text numberOfLines={1} style={styles.orderPreviewText}>{operationLabels[relatedOrder.operationType]}</Text>
    </View> : <View style={styles.freePreview}><Text style={styles.freePreviewText}>{candidate.windowLabel}</Text></View>}
    {candidate.reason ? <Text style={styles.reason}>{candidate.reason}</Text> : null}
    {!unavailable ? <View style={styles.selectAction}><Text style={styles.selectActionText}>{selected ? 'Борт обрано' : 'Обрати для рейсу'}</Text><Text style={styles.selectArrow}>›</Text></View> : null}
  </Pressable>;
}

function StateCard({ action, loading, onAction, title }: { action?: string; loading?: boolean; onAction?(): void; title: string }) {
  return <View style={styles.stateCard}>{loading ? <ActivityIndicator color={colors.primary} /> : null}<Text style={styles.stateTitle}>{title}</Text>{action ? <Pressable accessibilityRole="button" onPress={onAction} style={styles.retryButton}><Text style={styles.retryText}>{action}</Text></Pressable> : null}</View>;
}

const formatTime = (value: string) => new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatDateTime = (value: string) => new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas }, content: { gap: 14, padding: 16 }, header: { flexDirection: 'row', alignItems: 'center', gap: 12 }, backButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.surface, ...shadows.card }, backText: { color: colors.primary, fontSize: 31, lineHeight: 34, marginTop: -2 }, headerCopy: { flex: 1 }, eyebrow: { color: colors.textSecondary, fontSize: 10, fontWeight: '800', letterSpacing: 1 }, title: { color: colors.text, fontSize: 22, fontWeight: '800' }, subtitle: { marginTop: 2, color: colors.textMuted, fontSize: 12, fontWeight: '700' }, orderContextCard: { borderRadius: 16, backgroundColor: colors.surface, padding: 13, ...shadows.card }, contextTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }, contextLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' }, contextTime: { marginTop: 2, color: colors.text, fontSize: 15, fontWeight: '800' }, contextBadges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 5 }, contextBadge: { borderRadius: 7, backgroundColor: colors.primarySoft, paddingHorizontal: 7, paddingVertical: 4 }, contextBadgeUrgent: { backgroundColor: colors.dangerSoft }, contextBadgeVip: { backgroundColor: colors.vipSoft }, contextBadgeText: { color: colors.primaryText, fontSize: 10, fontWeight: '800' }, contextBadgeTextUrgent: { color: colors.dangerStrong }, contextBadgeTextVip: { color: colors.vipText }, contextOperation: { marginTop: 10, color: colors.textSecondary, fontSize: 12, fontWeight: '800' }, contextRoute: { marginTop: 3, color: colors.textMuted, fontSize: 11, fontWeight: '600' }, contextAttention: { alignSelf: 'flex-start', marginTop: 9, borderRadius: 7, backgroundColor: colors.attentionAccentSoft, paddingHorizontal: 7, paddingVertical: 4 }, contextAttentionText: { color: colors.attentionAccent, fontSize: 10, fontWeight: '800' }, notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 14, backgroundColor: colors.infoSoft, padding: 12 }, noticeText: { flex: 1, color: colors.info, fontSize: 12, fontWeight: '700', lineHeight: 17 }, section: { gap: 8 }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' }, list: { gap: 8 }, candidateCard: { borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 16, backgroundColor: colors.surface, padding: 13, ...shadows.card }, candidateUnavailable: { opacity: 0.72 }, candidateSelected: { borderColor: colors.primary, borderWidth: 2 }, candidatePressed: { opacity: 0.84 }, cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 7 }, cardTitle: { flex: 1, minWidth: 0 }, boardNumber: { color: colors.text, fontSize: 16, fontWeight: '800' }, model: { marginTop: 2, color: colors.textSecondary, fontSize: 11, fontWeight: '600' }, vehicleCaption: { marginTop: 2, color: colors.textMuted, fontSize: 10, fontWeight: '600' }, availabilityPill: { borderRadius: 7, backgroundColor: colors.successSoft, paddingHorizontal: 7, paddingVertical: 4 }, warningPill: { backgroundColor: colors.attentionAccentSoft }, unavailablePill: { backgroundColor: colors.surfaceMuted }, availabilityText: { color: colors.successStrong, fontSize: 10, fontWeight: '800' }, warningText: { color: colors.attentionAccent, }, unavailableText: { color: colors.textMuted }, driverRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: colors.borderSubtle, paddingTop: 9 }, driverCopy: { flex: 1 }, driverLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' }, driverValue: { marginTop: 1, color: colors.textSecondary, fontSize: 12, fontWeight: '800' }, shiftTime: { color: colors.textMuted, fontSize: 11, fontWeight: '700' }, orderPreview: { marginTop: 10, borderRadius: 10, backgroundColor: colors.surfaceMuted, padding: 9 }, orderPreviewLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' }, orderPreviewTitle: { marginTop: 2, color: colors.textSecondary, fontSize: 12, fontWeight: '800' }, orderPreviewText: { marginTop: 2, color: colors.textMuted, fontSize: 11, fontWeight: '600' }, freePreview: { marginTop: 10, borderRadius: 10, backgroundColor: colors.successSoft, padding: 9 }, freePreviewText: { color: colors.successStrong, fontSize: 12, fontWeight: '800' }, reason: { marginTop: 8, color: colors.attentionAccent, fontSize: 11, fontWeight: '700', lineHeight: 16 }, selectAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 11, borderTopWidth: 1, borderTopColor: colors.borderSubtle, paddingTop: 10 }, selectActionText: { color: colors.primary, fontSize: 12, fontWeight: '800' }, selectArrow: { color: colors.primary, fontSize: 24, lineHeight: 20 }, stateCard: { alignItems: 'center', gap: 10, borderRadius: 16, backgroundColor: colors.surface, padding: 24, ...shadows.card }, stateTitle: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center' }, retryButton: { borderRadius: 10, backgroundColor: colors.primary, paddingHorizontal: 14, paddingVertical: 9 }, retryText: { color: colors.onPrimary, fontSize: 11, fontWeight: '800' },
});
