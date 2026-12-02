import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import type { OrderDetail } from '@/services/orders/ordersModel';
import { useAppServices } from '@/state/AppServicesProvider';
import { useFleet } from '@/state/FleetProvider';
import { useOrders } from '@/state/OrdersProvider';
import {
  getLogistWizardFallbackHref,
  getWorkspaceRootHref,
} from '@/features/workspaceBackNavigation';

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
  getVehicleServiceClass,
  mapHttpLogistVehicleCandidates,
} from './logistVehicleCandidatesModel';
import {
  canRunLogistAssignmentWizard,
  isOrderVersionConflict,
} from './logistAssignmentActionModel';

type ScreenState = {
  error: Error | null;
  order: OrderDetail | null;
  status: 'error' | 'loading' | 'not_found' | 'success';
};

export function LogistAssignmentConfirmationScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { config } = useAppServices();
  const { assignVehicle, ensureLoaded, getOrder, listVehicleCandidates, orderIds, ordersById, reassignVehicle } = useOrders();
  const { isReady, shifts, users, vehicles } = useFleet();
  const [assignmentDraft, setAssignmentDraft] = useState<LogistAssignmentDraft | null>(
    () => (id ? getLogistAssignmentDraft(id) : null),
  );
  const [state, setState] = useState<ScreenState>({
    error: null,
    order: null,
    status: 'loading',
  });
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);
  const [httpCandidates, setHttpCandidates] = useState<ReturnType<typeof mapHttpLogistVehicleCandidates> | null>(null);

  const returnToVehicleChoice = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(id
      ? getLogistWizardFallbackHref('confirmation', id)
      : getWorkspaceRootHref('logist'));
  }, [id]);

  const load = useCallback(async () => {
    if (!id) {
      setState({ error: null, order: null, status: 'not_found' });
      return;
    }

    const draft = getLogistAssignmentDraft(id);
    if (!draft || draft.executorPaymentMinor <= 0 || !draft.selectedVehicleId) {
      router.replace(`/(app)/logist/orders/${id}/vehicles`);
      return;
    }

    setAssignmentDraft(draft);
    setState((current) => ({
      error: null,
      order: current.order,
      status: current.order ? 'success' : 'loading',
    }));
    try {
      const [order] = await Promise.all([getOrder(id), ensureLoaded()]);
      const nextHttpCandidates = config.apiMode === 'http'
        ? await listVehicleCandidates(id, draft.durationMinutes)
        : null;
      setHttpCandidates(nextHttpCandidates
        ? mapHttpLogistVehicleCandidates(nextHttpCandidates, order, draft.durationMinutes)
        : null);
      if (!canRunLogistAssignmentWizard(order)) {
        router.replace(`/(app)/logist/orders/${id}`);
        return;
      }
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
  }, [config.apiMode, ensureLoaded, getOrder, id, listVehicleCandidates]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const estimatedEndAt = state.order && assignmentDraft
    ? getEstimatedEndAt(state.order.scheduledAt, assignmentDraft.durationMinutes)
    : null;
  const selectedCandidate = useMemo(() => {
    if (config.apiMode === 'http') {
      return httpCandidates?.find((candidate) => candidate.vehicle.id === assignmentDraft?.selectedVehicleId) ?? null;
    }
    if (!state.order || !assignmentDraft || !estimatedEndAt) return null;
    return buildLogistVehicleCandidates({
      estimatedEndAt,
      order: state.order,
      orders: [
        ...orderIds.map((candidateId) => ordersById[candidateId]),
        ...buildMockLogistAvailabilityOrders({
          estimatedEndAt,
          order: state.order,
          vehicleIds: vehicles.map((vehicle) => vehicle.id),
        }),
      ],
      shifts,
      users,
      vehicles,
    }).find((candidate) => candidate.vehicle.id === assignmentDraft.selectedVehicleId) ?? null;
  }, [assignmentDraft, config.apiMode, estimatedEndAt, httpCandidates, orderIds, ordersById, shifts, state.order, users, vehicles]);

  const assign = useCallback(async () => {
    const draft = assignmentDraft;
    if (!id || !state.order || !estimatedEndAt || !draft || !selectedCandidate || selectedCandidate.availability === 'unavailable') {
      return;
    }

    setAssignmentError(null);
    setIsAssigning(true);
    try {
      const assignmentInput = {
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
        durationMinutes: draft.durationMinutes,
        estimatedEndAt,
        expectedVersion: state.order.version ?? 1,
        idempotencyKey: `assign-${id}-${state.order.version ?? 1}-${selectedCandidate.vehicle.id}`,
        plannedExecutorPaymentMinor: draft.executorPaymentMinor,
      };
      if (state.order.status === 'assigned') {
        await reassignVehicle(id, {
          ...assignmentInput,
          idempotencyKey: `reassign-${id}-${state.order.version ?? 1}-${selectedCandidate.vehicle.id}`,
          reason: 'Зміна призначення логістом',
        });
      } else {
        await assignVehicle(id, assignmentInput);
      }
      if (state.order.priority === 'planned') {
        clearLogistAssignmentDraft(id);
      } else {
        saveLogistAssignmentDraft(id, { ...draft, selectedVehicleId: null });
      }
      router.replace(
        state.order.priority === 'planned'
          ? `/(app)/logist/orders/${id}/result`
          : `/(app)/logist/orders/${id}/waiting`,
      );
    } catch (cause) {
      if (isOrderVersionConflict(cause)) {
        // A dispatcher can change the schedule while the logist is already on
        // the third wizard step. Re-read both order and candidates, preserve
        // the draft, and require one explicit confirmation with fresh data.
        await load();
        setAssignmentError('Дані замовлення оновлено. Перевірте борт і повторіть призначення.');
      } else {
        setAssignmentError(cause instanceof Error ? cause.message : 'Не вдалося призначити борт. Спробуйте ще раз.');
      }
    } finally {
      setIsAssigning(false);
    }
  }, [assignVehicle, assignmentDraft, estimatedEndAt, id, load, reassignVehicle, selectedCandidate, state.order]);

  const isUrgent = state.order?.priority === 'urgent';
  const unavailable = !selectedCandidate || selectedCandidate.availability === 'unavailable';

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.page}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 144 + insets.bottom }]} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Pressable accessibilityLabel="Повернутися до вибору борта" accessibilityRole="button" hitSlop={8} onPress={returnToVehicleChoice} style={styles.headerButton}>
              <Text style={styles.backText}>‹</Text>
            </Pressable>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>Підтвердження</Text>
              <Text style={styles.step}>Крок 3 з 3</Text>
            </View>
            <View style={styles.headerSpacer} />
          </View>

          {state.status === 'loading' || (state.status === 'success' && config.apiMode !== 'http' && !isReady) ? <StateCard loading title="Перевіряємо призначення…" /> : null}
          {state.status === 'not_found' ? <StateCard action="Повернутися назад" onAction={returnToVehicleChoice} title="Замовлення не знайдено" /> : null}
          {state.status === 'error' ? <StateCard action="Спробувати ще раз" onAction={() => void load()} title="Не вдалося завантажити замовлення" /> : null}
          {state.status === 'success' && (config.apiMode === 'http' || isReady) && !selectedCandidate ? <StateCard action="Повернутися до вибору" onAction={returnToVehicleChoice} title="Обраний борт більше недоступний" /> : null}

          {state.status === 'success' && (config.apiMode === 'http' || isReady) && state.order && assignmentDraft && estimatedEndAt && selectedCandidate ? (
            <>
              <View style={styles.hero}>
                <View style={styles.checkmark}>
                  <SymbolView name={{ android: 'check', ios: 'checkmark', web: 'check' }} size={38} tintColor={colors.successStrong} />
                </View>
                <Text style={styles.heroTitle}>Підтвердити призначення</Text>
                <Text style={styles.heroSubtitle}>Ви призначаєте {selectedCandidate.vehicle.boardNumber} на замовлення</Text>
                <Text style={styles.orderNumber}>{state.order.orderNumber}</Text>
              </View>

              <View style={styles.summaryCard}>
                <SummaryRow label="Борт" value={`${selectedCandidate.vehicle.boardNumber} (${selectedCandidate.vehicle.plateNumber})`} />
                <SummaryRow label="Клас" value={getVehicleServiceClass(selectedCandidate.vehicle) === 'vip' ? 'VIP' : 'Стандарт'} />
                <SummaryRow label="Водій" value={selectedCandidate.currentDriver?.fullName ?? 'Буде визначено у зміні'} />
                <SummaryRow label="Початок" value={formatDateTime(state.order.scheduledAt)} />
                <SummaryRow label="Завершення" value={formatDateTime(estimatedEndAt)} />
                <SummaryRow label="Ціна для клієнта" value={formatMoney(state.order.clientPriceMinor ?? 0)} />
                <View style={styles.paymentRow}>
                  <Text style={styles.paymentLabel}>Планова виплата виконавцю</Text>
                  <Text style={styles.paymentValue}>{formatMoney(assignmentDraft.executorPaymentMinor)}</Text>
                </View>
              </View>

              {selectedCandidate.availability === 'warning' && selectedCandidate.reason ? (
                <View accessibilityRole="alert" style={styles.warningCard}>
                  <SymbolView name={{ android: 'warning_amber', ios: 'exclamationmark.triangle.fill', web: 'warning' }} size={19} tintColor={colors.attentionAccent} />
                  <View style={styles.noticeCopy}>
                    <Text style={styles.warningTitle}>Ризик у графіку</Text>
                    <Text style={styles.noticeText}>{selectedCandidate.reason}</Text>
                  </View>
                </View>
              ) : null}

              <View style={styles.infoCard}>
                <SymbolView name={{ android: 'verified_user', ios: 'checkmark.shield', web: 'verified_user' }} size={19} tintColor={colors.info} />
                <Text style={styles.infoText}>{isUrgent
                  ? 'Після призначення водій отримає замовлення та матиме час, щоб підтвердити готовність.'
                  : 'Замовлення буде закріплене за бортом. Водій побачить його, коли відкриє зміну на цьому борту.'}</Text>
              </View>

              {unavailable ? (
                <View accessibilityRole="alert" style={styles.errorCard}>
                  <Text style={styles.errorText}>Цей борт більше недоступний. Поверніться до вибору та оберіть інший.</Text>
                </View>
              ) : null}
              {assignmentError ? <View accessibilityRole="alert" style={styles.errorCard}><Text style={styles.errorText}>{assignmentError}</Text></View> : null}
            </>
          ) : null}
        </ScrollView>

        {state.status === 'success' && isReady && selectedCandidate ? (
          <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
            <Pressable accessibilityLabel="Підтвердити призначення" accessibilityRole="button" accessibilityState={{ disabled: unavailable || isAssigning }} disabled={unavailable || isAssigning} onPress={() => void assign()} style={({ pressed }) => [styles.primaryButton, (unavailable || isAssigning) && styles.primaryButtonDisabled, pressed && !unavailable && !isAssigning && styles.pressed]}>
              <Text style={styles.primaryButtonText}>{isAssigning ? 'Призначаємо…' : 'Підтвердити призначення'}</Text>
            </Pressable>
            <Pressable accessibilityLabel="Повернутися до вибору" accessibilityRole="button" disabled={isAssigning} onPress={returnToVehicleChoice} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Повернутися до вибору</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.summaryRow}><Text style={styles.summaryLabel}>{label}</Text><Text numberOfLines={1} style={styles.summaryValue}>{value}</Text></View>;
}

function StateCard({ action, loading, onAction, title }: { action?: string; loading?: boolean; onAction?(): void; title: string }) {
  return <View style={styles.stateCard}>{loading ? <ActivityIndicator color={colors.primary} /> : null}<Text style={styles.stateTitle}>{title}</Text>{action ? <Pressable accessibilityRole="button" onPress={onAction} style={styles.retryButton}><Text style={styles.retryText}>{action}</Text></Pressable> : null}</View>;
}

const formatDateTime = (value: string) => new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatMoney = (minor: number) => `${new Intl.NumberFormat('uk-UA').format(minor / 100)} ₴`;

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  page: { flex: 1 },
  content: { gap: 16, padding: 16 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  headerButton: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 12, height: 42, justifyContent: 'center', width: 42, ...shadows.card },
  headerSpacer: { height: 42, width: 42 },
  backText: { color: colors.primary, fontSize: 31, lineHeight: 34, marginTop: -2 },
  headerCopy: { alignItems: 'center' },
  title: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  step: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 2 },
  hero: { alignItems: 'center', paddingHorizontal: 18, paddingTop: 4 },
  checkmark: { alignItems: 'center', backgroundColor: colors.successSoft, borderColor: colors.successStrong, borderRadius: 38, borderWidth: 2, height: 76, justifyContent: 'center', width: 76 },
  heroTitle: { color: colors.primary, fontSize: 21, fontWeight: '800', marginTop: 16, textAlign: 'center' },
  heroSubtitle: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', lineHeight: 19, marginTop: 7, textAlign: 'center' },
  orderNumber: { color: colors.primary, fontSize: 15, fontWeight: '800', marginTop: 3 },
  summaryCard: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 16, borderWidth: 1, gap: 12, padding: 14, ...shadows.card },
  summaryRow: { alignItems: 'center', flexDirection: 'row', gap: 16, justifyContent: 'space-between' },
  summaryLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  summaryValue: { color: colors.primary, flex: 1, fontSize: 13, fontWeight: '800', textAlign: 'right' },
  paymentRow: { alignItems: 'center', borderTopColor: colors.borderSubtle, borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginTop: 2, paddingTop: 12 },
  paymentLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  paymentValue: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  warningCard: { alignItems: 'flex-start', backgroundColor: colors.attentionAccentSoft, borderColor: colors.attentionAccent, borderRadius: 14, borderWidth: 1, flexDirection: 'row', gap: 10, padding: 13 },
  infoCard: { alignItems: 'flex-start', backgroundColor: colors.infoSoft, borderColor: colors.borderSubtle, borderRadius: 14, borderWidth: 1, flexDirection: 'row', gap: 10, padding: 13 },
  noticeCopy: { flex: 1, minWidth: 0 },
  warningTitle: { color: colors.attentionAccent, fontSize: 13, fontWeight: '800' },
  noticeText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', lineHeight: 18, marginTop: 3 },
  infoText: { color: colors.textSecondary, flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 18 },
  errorCard: { backgroundColor: colors.dangerSurface, borderColor: colors.dangerBorder, borderRadius: 14, borderWidth: 1, padding: 12 },
  errorText: { color: colors.dangerStrong, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  footer: { backgroundColor: colors.canvas, borderTopColor: colors.borderSubtle, borderTopWidth: 1, bottom: 0, gap: 8, left: 0, paddingHorizontal: 16, paddingTop: 10, position: 'absolute', right: 0, ...shadows.floating },
  primaryButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 13, justifyContent: 'center', minHeight: 49, paddingHorizontal: 14 },
  primaryButtonDisabled: { backgroundColor: colors.disabled },
  primaryButtonText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  secondaryButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 42 },
  secondaryButtonText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  pressed: { opacity: 0.84 },
  stateCard: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 16, gap: 10, padding: 24, ...shadows.card },
  stateTitle: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  retryButton: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: colors.onPrimary, fontSize: 11, fontWeight: '800' },
});
