import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { useAppServices } from '@/state/AppServicesProvider';

import {
  clearLogistAssignmentDraft,
  getEstimatedEndAt,
  getLogistAssignmentDraft,
  saveLogistAssignmentDraft,
  type LogistAssignmentDraft,
} from './logistAssignmentConditionsModel';
import {
  buildLogistVehicleCandidates,
  buildMockLogistAvailabilityOrders,
  getCandidateWindowDurationMinutes,
  getVehicleServiceClass,
  type LogistVehicleCandidate,
  type LogistVehicleCandidateAvailability,
} from './logistVehicleCandidatesModel';
import { LogistWarningAssignmentModal } from './LogistWarningAssignmentModal';

type ScreenState =
  | { order: OrderDetail | null; status: 'loading' | 'not_found'; error: null }
  | { order: OrderDetail; status: 'success'; error: null }
  | { order: OrderDetail | null; status: 'error'; error: Error };

const availabilityCopy: Record<LogistVehicleCandidateAvailability, string> = {
  available: 'Вільний',
  unavailable: 'Недоступний',
  warning: 'Увага',
};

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
  const { config } = useAppServices();
  const { assignVehicle, ensureLoaded, getOrder, orderIds, ordersById } = useOrders();
  const { isReady, refresh: refreshFleet, shifts, users, vehicles } = useFleet();
  const [assignmentDraft, setAssignmentDraft] = useState<LogistAssignmentDraft | null>(
    () => (id ? getLogistAssignmentDraft(id) : null),
  );
  const [state, setState] = useState<ScreenState>({
    error: null,
    order: null,
    status: 'loading',
  });
  const [confirmingWarning, setConfirmingWarning] = useState(false);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (!id) {
      setState({ error: null, order: null, status: 'not_found' });
      return;
    }

    const savedDraft = getLogistAssignmentDraft(id);
    if (!savedDraft || savedDraft.executorPaymentMinor <= 0) {
      router.replace(`/(app)/logist/orders/${id}/conditions`);
      return;
    }
    setAssignmentDraft(savedDraft);
    setState((current) => {
      if (!refresh && current.order) {
        return { error: null, order: current.order, status: 'success' };
      }
      return { error: null, order: current.order, status: 'loading' };
    });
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

  const estimatedEndAt = state.order && assignmentDraft
    ? getEstimatedEndAt(state.order.scheduledAt, assignmentDraft.durationMinutes)
    : null;
  const candidates = useMemo(
    () => state.order && estimatedEndAt
      ? buildLogistVehicleCandidates({
          estimatedEndAt,
          order: state.order,
          orders: [
            ...orderIds.map((candidateId) => ordersById[candidateId]),
            ...(config.apiMode === 'mock'
              ? buildMockLogistAvailabilityOrders({ estimatedEndAt, order: state.order, vehicleIds: vehicles.map((vehicle) => vehicle.id) })
              : []),
          ],
          shifts,
          users,
          vehicles,
        })
      : [],
    [config.apiMode, estimatedEndAt, orderIds, ordersById, shifts, state.order, users, vehicles],
  );
  const groupedCandidates = useMemo(() => ({
    available: candidates.filter((candidate) => candidate.availability === 'available'),
    warning: candidates.filter((candidate) => candidate.availability === 'warning'),
    unavailable: candidates.filter((candidate) => candidate.availability === 'unavailable'),
  }), [candidates]);
  const selectedCandidate = candidates.find(
    (candidate) => candidate.vehicle.id === assignmentDraft?.selectedVehicleId,
  ) ?? null;

  const refresh = useCallback(async () => {
    await Promise.all([load(true), refreshFleet()]);
  }, [load, refreshFleet]);
  const goBack = useCallback(() => router.back(), []);
  const showHelp = useCallback(() => {
    Alert.alert(
      'Вибір борта',
      'Доступність розраховується для часу та тривалості, вказаних на попередньому кроці. Мінімальний безпечний запас між рейсами — 30 хвилин.',
    );
  }, []);
  const selectVehicle = useCallback((vehicleId: string) => {
    if (!id || !assignmentDraft) return;
    const nextDraft = { ...assignmentDraft, selectedVehicleId: vehicleId };
    setAssignmentDraft(nextDraft);
    saveLogistAssignmentDraft(id, nextDraft);
  }, [assignmentDraft, id]);
  const cancel = useCallback(() => {
    if (id) clearLogistAssignmentDraft(id);
    if (id) router.replace(`/(app)/logist/orders/${id}`);
  }, [id]);
  const performAssignment = useCallback(async () => {
    if (!id || !assignmentDraft || !selectedCandidate || !estimatedEndAt || !state.order) return;
    setAssignmentError(null);
    setIsAssigning(true);
    try {
      await assignVehicle(id, {
        activeVehicleShift: selectedCandidate.activeShift && selectedCandidate.currentDriver
          ? {
              driver: {
                id: selectedCandidate.currentDriver.id,
                name: selectedCandidate.currentDriver.fullName,
              },
              id: selectedCandidate.activeShift.id,
              startedAt: selectedCandidate.activeShift.startedAt,
            }
          : null,
        assignedVehicle: {
          boardNumber: selectedCandidate.vehicle.boardNumber,
          id: selectedCandidate.vehicle.id,
          model: selectedCandidate.vehicle.model,
          plateNumber: selectedCandidate.vehicle.plateNumber,
        },
        estimatedEndAt,
        expectedVersion: state.order.version ?? 1,
        idempotencyKey: `assign-${id}-${state.order.version ?? 1}-${selectedCandidate.vehicle.id}`,
      });
      clearLogistAssignmentDraft(id);
      setConfirmingWarning(false);
      router.replace(`/(app)/logist/orders/${id}`);
    } catch (cause) {
      setAssignmentError(cause instanceof Error ? cause.message : 'Не вдалося призначити борт. Спробуйте ще раз.');
    } finally {
      setIsAssigning(false);
    }
  }, [assignVehicle, assignmentDraft, estimatedEndAt, id, selectedCandidate, state.order]);
  const requestAssignment = useCallback(() => {
    if (!selectedCandidate) return;
    if (selectedCandidate.availability === 'warning') {
      setAssignmentError(null);
      setConfirmingWarning(true);
      return;
    }
    void performAssignment();
  }, [performAssignment, selectedCandidate]);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.page}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: 144 + insets.bottom }]}
          refreshControl={
            <RefreshControl
              onRefresh={() => void refresh()}
              refreshing={state.status === 'loading' && state.order !== null}
              tintColor={colors.primary}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable accessibilityLabel="Назад" accessibilityRole="button" hitSlop={8} onPress={goBack} style={styles.headerButton}>
              <Text style={styles.backText}>‹</Text>
            </Pressable>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>Вибір борта</Text>
              <Text style={styles.step}>Крок 2 з 2</Text>
            </View>
            <Pressable accessibilityLabel="Допомога" accessibilityRole="button" hitSlop={8} onPress={showHelp} style={styles.headerButton}>
              <SymbolView name={{ android: 'help_outline', ios: 'questionmark.circle', web: 'help' }} size={22} tintColor={colors.primary} />
            </Pressable>
          </View>

          {state.status === 'loading' && !state.order ? <StateCard loading title="Перевіряємо доступність бортів…" /> : null}
          {state.status === 'success' && !isReady ? <StateCard loading title="Перевіряємо доступність бортів…" /> : null}
          {state.status === 'not_found' ? <StateCard action="Повернутися назад" onAction={goBack} title="Замовлення не знайдено" /> : null}
          {state.status === 'error' ? <StateCard action="Спробувати ще раз" onAction={() => void load()} title="Не вдалося завантажити замовлення" /> : null}
          {state.status === 'success' && isReady && assignmentDraft && estimatedEndAt ? (
            <>
              <OrderContextCard draft={assignmentDraft} estimatedEndAt={estimatedEndAt} order={state.order} />
              <CandidateSection candidates={groupedCandidates.available} selectedVehicleId={assignmentDraft.selectedVehicleId} title="Доступні борти" onSelect={selectVehicle} />
              <CandidateSection candidates={groupedCandidates.warning} selectedVehicleId={assignmentDraft.selectedVehicleId} title="Доступні з попередженням" onSelect={selectVehicle} />
              <CandidateSection candidates={groupedCandidates.unavailable} selectedVehicleId={assignmentDraft.selectedVehicleId} title="Недоступні борти" onSelect={selectVehicle} />
              <View style={styles.infoNotice}>
                <SymbolView name={{ android: 'info', ios: 'info.circle', web: 'info' }} size={18} tintColor={colors.info} />
                <Text style={styles.infoNoticeText}>Показано борти за часом подачі й тривалістю цього замовлення. Вільний борт можна призначити одразу.</Text>
              </View>
            </>
          ) : null}
        </ScrollView>

        {state.status === 'success' && isReady ? (
          <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
            <Pressable accessibilityLabel={selectedCandidate ? `Призначити ${selectedCandidate.vehicle.boardNumber}` : 'Призначити борт'} accessibilityRole="button" accessibilityState={{ disabled: !selectedCandidate || isAssigning }} disabled={!selectedCandidate || isAssigning} onPress={requestAssignment} style={({ pressed }) => [styles.assignButton, (!selectedCandidate || isAssigning) && styles.assignButtonDisabled, pressed && selectedCandidate && !isAssigning && styles.pressed]}>
              <SymbolView name={{ android: 'directions_car', ios: 'car', web: 'directions_car' }} size={19} tintColor={colors.onPrimary} />
              <Text style={styles.assignText}>{isAssigning ? 'Призначаємо…' : selectedCandidate ? `Призначити ${selectedCandidate.vehicle.boardNumber}` : 'Призначити борт'}</Text>
            </Pressable>
            <Pressable accessibilityLabel="Скасувати" accessibilityRole="button" disabled={isAssigning} onPress={cancel} style={styles.cancelButton}>
              <Text style={styles.cancelText}>Скасувати</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <LogistWarningAssignmentModal
        boardNumber={selectedCandidate?.vehicle.boardNumber ?? 'Обраний борт'}
        cancelLabel="Повернутися до вибору"
        confirmLabel="Призначити попри ризик"
        description={selectedCandidate?.reason ?? 'У графіку цього борта є ризик затримки.'}
        errorMessage={assignmentError}
        loading={isAssigning}
        onCancel={() => { if (!isAssigning) setConfirmingWarning(false); }}
        onConfirm={() => void performAssignment()}
        visible={confirmingWarning}
      />
    </SafeAreaView>
  );
}

function OrderContextCard({ draft, estimatedEndAt, order }: { draft: LogistAssignmentDraft; estimatedEndAt: string; order: OrderDetail }) {
  const unresolvedReasons = order.attentionReasons?.filter((reason) => reason.resolvedAt === null) ?? [];
  return <View accessibilityLabel={`Замовлення ${order.orderNumber}. Початок ${formatDateTime(order.scheduledAt)}. Завершення ${formatDateTime(estimatedEndAt)}. Планова виплата ${formatMoney(draft.executorPaymentMinor)}`} style={styles.orderContextCard}>
    <View style={styles.contextTopRow}>
      <View style={styles.contextIdentity}>
        <Text numberOfLines={1} style={styles.orderNumber}>{order.orderNumber}</Text>
        <Text style={styles.contextSeparator}>•</Text>
        <Text style={styles.contextDate}>{formatDate(order.scheduledAt)}</Text>
      </View>
      <Text style={styles.timeRange}>{formatTime(order.scheduledAt)} – {formatTime(estimatedEndAt)}</Text>
    </View>
    <View style={styles.badges}>
      {unresolvedReasons.length > 0 ? <View style={styles.attentionBadge}><Text style={styles.attentionText}>⚠ Потребують уваги</Text><Text style={styles.attentionCount}>{unresolvedReasons.length}</Text></View> : null}
      <View style={[styles.badge, order.priority === 'urgent' && styles.urgentBadge]}><Text style={[styles.badgeText, order.priority === 'urgent' && styles.urgentText]}>{order.priority === 'urgent' ? 'Терміново' : 'Планово'}</Text></View>
      <View style={[styles.badge, order.serviceClass === 'vip' && styles.vipBadge]}><Text style={[styles.badgeText, order.serviceClass === 'vip' && styles.vipText]}>{order.serviceClass === 'vip' ? 'VIP' : 'Стандарт'}</Text></View>
    </View>
    <View style={styles.routeBlock}>
      <RouteLine color={colors.successDot} text={order.pickupAddress} />
      <RouteLine color={colors.routeDestination} text={order.destinationAddress} />
    </View>
    <View style={styles.operationRow}><SymbolView name={{ android: 'description', ios: 'doc.text', web: 'description' }} size={17} tintColor={colors.textMuted} /><Text style={styles.operationText}>{operationLabels[order.operationType]}</Text></View>
    <View style={styles.paymentBox}><View><Text style={styles.paymentLabel}>Планова виплата виконавцю</Text><Text style={styles.paymentCaption}>З умов виконання</Text></View><Text style={styles.paymentValue}>{formatMoney(draft.executorPaymentMinor)}</Text></View>
  </View>;
}

function RouteLine({ color, text }: { color: string; text: string }) {
  return <View style={styles.routeLine}><View style={[styles.routeDot, { backgroundColor: color }]} /><Text numberOfLines={1} style={styles.routeText}>{text}</Text></View>;
}

function CandidateSection({ candidates, onSelect, selectedVehicleId, title }: { candidates: readonly LogistVehicleCandidate[]; onSelect(vehicleId: string): void; selectedVehicleId: string | null; title: string }) {
  const color = title === 'Доступні борти' ? colors.successDot : title === 'Доступні з попередженням' ? colors.warningAccent : colors.danger;
  return <View style={styles.section}><View style={styles.sectionTitleRow}><View style={[styles.sectionDot, { backgroundColor: color }]} /><Text style={styles.sectionTitle}>{title} ({candidates.length})</Text></View>{candidates.length > 0 ? <View style={styles.list}>{candidates.map((candidate) => <VehicleCandidateCard candidate={candidate} key={candidate.vehicle.id} onSelect={onSelect} selected={selectedVehicleId === candidate.vehicle.id} />)}</View> : <Text style={styles.emptySection}>Наразі таких бортів немає</Text>}</View>;
}

function VehicleCandidateCard({ candidate, onSelect, selected }: { candidate: LogistVehicleCandidate; onSelect(vehicleId: string): void; selected: boolean }) {
  const unavailable = candidate.availability === 'unavailable';
  const duration = getCandidateWindowDurationMinutes(candidate);
  const isWarning = candidate.availability === 'warning';
  const previousOrderHasWarning = candidate.warningSources.includes('previous_order');
  const nextOrderHasWarning = candidate.warningSources.includes('next_order');
  const warningSourceDescription = previousOrderHasWarning && nextOrderHasWarning
    ? 'Ризик пов’язаний із попереднім і наступним замовленнями'
    : previousOrderHasWarning
      ? 'Ризик пов’язаний із попереднім замовленням'
      : nextOrderHasWarning
        ? 'Ризик пов’язаний із наступним замовленням'
        : null;
  const scheduleColor = unavailable
    ? colors.textMuted
    : colors.successStrong;
  const unavailableUntil = candidate.blockingOrder?.scheduledEndAt
    ?? candidate.blockingOrder?.scheduledAt
    ?? null;
  const unavailableReason = candidate.blockingOrder
    ? 'Активне замовлення'
    : candidate.reason;

  return <Pressable accessibilityLabel={`${candidate.vehicle.boardNumber}. ${availabilityCopy[candidate.availability]}. ${candidate.reason ?? 'Доступний для призначення'}${warningSourceDescription ? `. ${warningSourceDescription}` : ''}`} accessibilityRole="radio" accessibilityState={{ disabled: unavailable, selected }} disabled={unavailable} onPress={() => onSelect(candidate.vehicle.id)} style={({ pressed }) => [styles.candidateCard, unavailable && styles.candidateUnavailable, pressed && !unavailable && styles.pressed]}>
    <View style={styles.candidateHeader}>
      <View style={[styles.radio, selected && styles.radioSelected]}>{selected ? <View style={styles.radioDot} /> : null}</View>
      <View style={styles.candidateMain}>
        <View style={styles.candidateTitleRow}><Text style={styles.boardNumber}>{candidate.vehicle.boardNumber}</Text><Text style={styles.plate}>{candidate.vehicle.plateNumber}</Text></View>
        <Text style={styles.vehicleClass}>Клас: {getVehicleServiceClass(candidate.vehicle) === 'vip' ? 'VIP' : 'Стандарт'}</Text>
        <Text numberOfLines={1} style={styles.driverText}>Водій: {candidate.currentDriver?.fullName ?? 'Немає активної зміни'}</Text>
      </View>
      <View style={styles.candidateStatusSlot}>
        {unavailable
          ? <SymbolView name={{ android: 'lock', ios: 'lock.fill', web: 'lock' }} size={19} tintColor={colors.textMuted} />
          : <View style={[styles.statusPill, isWarning && styles.statusPillWarning]}><Text style={[styles.statusPillText, isWarning && styles.statusPillWarningText]}>Вільний</Text></View>}
      </View>
    </View>
    <View style={[styles.availabilityStrip, unavailable && styles.availabilityStripUnavailable]}>
      <SymbolView name={unavailable ? { android: 'lock', ios: 'lock.fill', web: 'lock' } : { android: 'schedule', ios: 'clock', web: 'schedule' }} size={21} tintColor={scheduleColor} />
      <View style={styles.availabilityCopy}>
        <Text style={styles.availabilityLabel}>{unavailable ? 'Недоступний борт' : 'Наступний інтервал'}</Text>
        <Text numberOfLines={unavailable ? 2 : 1} style={[styles.availabilityValue, { color: scheduleColor }]}>{unavailable ? unavailableReason : `${formatTime(candidate.windowStartAt)} – ${formatTime(candidate.windowEndAt)}`}</Text>
        <Text style={styles.availabilityCaption}>{unavailable ? (unavailableUntil ? `Зайнятий до ${formatTime(unavailableUntil)}` : 'Призначення неможливе') : formatDuration(duration)}</Text>
      </View>
    </View>
    {!unavailable ? <View style={styles.orderSchedule}>
      <View style={styles.previousOrderColumn}>
        <Text style={styles.nextOrderLabel}>Попереднє замовлення</Text>
        {candidate.previousOrder ? (
          <>
            <Text adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1} style={[styles.nextOrderTime, previousOrderHasWarning && styles.nextOrderValueWarning]}>{formatOrderInterval(candidate.previousOrder.scheduledAt, candidate.previousOrder.scheduledEndAt)}</Text>
            <Text numberOfLines={1} style={styles.nextOrderNumber}>{candidate.previousOrder.orderNumber}</Text>
          </>
        ) : (
          <Text style={styles.nextOrderValue}>немає</Text>
        )}
      </View>
      <View style={styles.nextOrderColumn}>
        <Text style={styles.nextOrderLabel}>Наступне замовлення</Text>
        {candidate.nextOrder ? (
          <>
            <Text adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1} style={[styles.nextOrderTime, nextOrderHasWarning && styles.nextOrderValueWarning]}>{formatOrderInterval(candidate.nextOrder.scheduledAt, candidate.nextOrder.scheduledEndAt)}</Text>
            <Text numberOfLines={1} style={styles.nextOrderNumber}>{candidate.nextOrder.orderNumber}</Text>
          </>
        ) : (
          <Text style={styles.nextOrderValue}>немає</Text>
        )}
      </View>
    </View> : null}
    {isWarning && candidate.reason ? <View style={styles.warningFooter}><SymbolView name={{ android: 'warning_amber', ios: 'exclamationmark.triangle', web: 'warning' }} size={17} tintColor={colors.attentionAccent} /><Text style={styles.warningFooterText}>{candidate.reason}</Text></View> : null}
    {selected ? <View pointerEvents="none" style={styles.candidateSelectedOutline} /> : null}
  </Pressable>;
}

function StateCard({ action, loading, onAction, title }: { action?: string; loading?: boolean; onAction?(): void; title: string }) {
  return <View style={styles.stateCard}>{loading ? <ActivityIndicator color={colors.primary} /> : null}<Text style={styles.stateTitle}>{title}</Text>{action ? <Pressable accessibilityRole="button" onPress={onAction} style={styles.retryButton}><Text style={styles.retryText}>{action}</Text></Pressable> : null}</View>;
}

const formatTime = (value: string) => new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatOrderInterval = (scheduledAt: string, scheduledEndAt: string | null | undefined) => {
  const start = formatTime(scheduledAt);
  const end = scheduledEndAt ? formatTime(scheduledEndAt) : null;
  return end && end !== start ? `${start} – ${end}` : start;
};
const formatDate = (value: string) => new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: 'short', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatDateTime = (value: string) => new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatMoney = (minor: number) => `${new Intl.NumberFormat('uk-UA').format(minor / 100)} ₴`;
const formatDuration = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)} год ${minutes % 60 ? `${minutes % 60} хв` : ''}`.trim() : `${minutes} хв`;

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas }, page: { flex: 1 }, content: { gap: 14, padding: 16 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }, headerButton: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 12, height: 42, justifyContent: 'center', width: 42, ...shadows.card }, backText: { color: colors.primary, fontSize: 31, lineHeight: 34, marginTop: -2 }, headerCopy: { alignItems: 'center' }, title: { color: colors.primary, fontSize: 18, fontWeight: '800' }, step: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 2 },
  orderContextCard: { backgroundColor: colors.surface, borderRadius: 16, padding: 14, ...shadows.card }, contextTopRow: { alignItems: 'center', flexDirection: 'row', gap: 10, justifyContent: 'space-between' }, contextIdentity: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 7, minWidth: 0 }, orderNumber: { color: colors.primary, flexShrink: 1, fontSize: 18, fontWeight: '800' }, contextSeparator: { color: colors.textMuted, fontSize: 11, fontWeight: '800' }, contextDate: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' }, timeRange: { color: colors.attentionAccent, fontSize: 14, fontWeight: '800' }, badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 11 }, badge: { backgroundColor: colors.primarySoft, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 4 }, badgeText: { color: colors.primaryText, fontSize: 10, fontWeight: '800' }, urgentBadge: { backgroundColor: colors.dangerSoft }, urgentText: { color: colors.dangerStrong }, vipBadge: { backgroundColor: colors.vipSoft }, vipText: { color: colors.vipText }, attentionBadge: { alignItems: 'center', backgroundColor: colors.attentionAccentSoft, borderRadius: 7, flexDirection: 'row', gap: 5, paddingHorizontal: 7, paddingVertical: 4 }, attentionText: { color: colors.attentionAccent, fontSize: 10, fontWeight: '800' }, attentionCount: { color: colors.primary, fontSize: 10, fontWeight: '800' }, routeBlock: { borderTopColor: colors.borderSubtle, borderTopWidth: 1, marginTop: 11, paddingTop: 11 }, routeLine: { alignItems: 'center', flexDirection: 'row', gap: 9, marginBottom: 10 }, routeDot: { borderRadius: 5, height: 10, width: 10 }, routeText: { color: colors.textSecondary, flex: 1, fontSize: 12, fontWeight: '700' }, operationRow: { alignItems: 'center', borderTopColor: colors.borderSubtle, borderTopWidth: 1, flexDirection: 'row', gap: 8, paddingTop: 11 }, operationText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' }, paymentBox: { alignItems: 'center', backgroundColor: colors.surfaceSubtle, borderColor: colors.borderSubtle, borderRadius: 9, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginTop: 13, padding: 10 }, paymentLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' }, paymentCaption: { color: colors.textMuted, fontSize: 10, marginTop: 2 }, paymentValue: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  section: { gap: 8 }, sectionTitleRow: { alignItems: 'center', flexDirection: 'row', gap: 7 }, sectionDot: { borderRadius: 5, height: 9, width: 9 }, sectionTitle: { color: colors.primary, fontSize: 15, fontWeight: '800' }, emptySection: { color: colors.textMuted, fontSize: 12, fontWeight: '600', paddingLeft: 16 }, list: { gap: 9 }, candidateCard: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 14, borderWidth: 1, overflow: 'hidden', ...shadows.card }, candidateSelectedOutline: { borderColor: colors.info, borderRadius: 14, borderWidth: 2, bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 }, candidateUnavailable: { backgroundColor: colors.surfaceSubtle, opacity: 0.68 }, pressed: { opacity: 0.84 }, candidateHeader: { alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 84, padding: 12 }, radio: { alignItems: 'center', borderColor: colors.borderStrong, borderRadius: 12, borderWidth: 2, height: 24, justifyContent: 'center', width: 24 }, radioSelected: { borderColor: colors.info, borderWidth: 6 }, radioDot: { backgroundColor: colors.surface, borderRadius: 2, height: 4, width: 4 }, candidateMain: { flex: 1, justifyContent: 'center', minWidth: 0 }, candidateTitleRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, boardNumber: { color: colors.primary, fontSize: 17, fontWeight: '800' }, plate: { backgroundColor: colors.primarySoft, borderRadius: 6, color: colors.primaryText, fontSize: 10, fontWeight: '800', overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 4 }, vehicleClass: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: 6 }, driverText: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', marginTop: 4 }, candidateStatusSlot: { alignItems: 'flex-end', alignSelf: 'flex-start', minWidth: 66 }, statusPill: { backgroundColor: colors.successSoft, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 5 }, statusPillWarning: { backgroundColor: colors.warningAccentSoft }, statusPillText: { color: colors.successStrong, fontSize: 10, fontWeight: '800' }, statusPillWarningText: { color: colors.warningAccent }, availabilityStrip: { alignItems: 'center', backgroundColor: colors.surfaceSubtle, borderTopColor: colors.borderSubtle, borderTopWidth: 1, flexDirection: 'row', gap: 9, paddingHorizontal: 12, paddingVertical: 10 }, availabilityStripUnavailable: { backgroundColor: colors.surfaceSubtle }, availabilityCopy: { flex: 1, minWidth: 0 }, availabilityLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' }, availabilityValue: { fontSize: 15, fontWeight: '800', marginTop: 2 }, availabilityCaption: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', marginTop: 2 }, orderSchedule: { alignItems: 'flex-start', flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 10 }, previousOrderColumn: { flex: 1, justifyContent: 'flex-start', minWidth: 0, paddingRight: 12 }, nextOrderColumn: { alignSelf: 'stretch', borderLeftColor: colors.borderSubtle, borderLeftWidth: 1, flex: 1, justifyContent: 'flex-start', minWidth: 0, paddingLeft: 12 }, nextOrderLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700', marginBottom: 3 }, nextOrderValue: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', lineHeight: 16, marginTop: 3 }, nextOrderTime: { color: colors.textSecondary, fontSize: 13, fontWeight: '800' }, nextOrderNumber: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', marginTop: 2 }, nextOrderValueWarning: { color: colors.attentionAccent, fontWeight: '800' }, warningFooter: { alignItems: 'center', backgroundColor: colors.warningAccentSoft, borderTopColor: colors.warningAccentSoft, borderTopWidth: 1, flexDirection: 'row', gap: 8, minHeight: 42, paddingHorizontal: 12, paddingVertical: 9 }, warningFooterText: { color: colors.attentionAccent, flex: 1, fontSize: 10, fontWeight: '700', lineHeight: 14 },
  infoNotice: { alignItems: 'flex-start', backgroundColor: colors.infoSoft, borderRadius: 12, flexDirection: 'row', gap: 8, padding: 11 }, infoNoticeText: { color: colors.info, flex: 1, fontSize: 11, fontWeight: '700', lineHeight: 16 }, footer: { backgroundColor: colors.canvas, borderTopColor: colors.borderSubtle, borderTopWidth: 1, gap: 8, left: 0, paddingHorizontal: 16, paddingTop: 10, position: 'absolute', right: 0, bottom: 0, ...shadows.floating }, assignButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 13, flexDirection: 'row', gap: 8, justifyContent: 'center', minHeight: 49, paddingHorizontal: 14 }, assignButtonDisabled: { backgroundColor: colors.disabled }, assignText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' }, cancelButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 42 }, cancelText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  stateCard: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 16, gap: 10, padding: 24, ...shadows.card }, stateTitle: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center' }, retryButton: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }, retryText: { color: colors.onPrimary, fontSize: 11, fontWeight: '800' },
});
