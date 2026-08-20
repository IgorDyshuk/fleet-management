import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import type { OrderDetail } from '@/services/orders/ordersModel';
import { useOrders } from '@/state/OrdersProvider';
import {
  getLogistWizardFallbackHref,
  getWorkspaceRootHref,
} from '@/features/workspaceBackNavigation';
import { DispatcherTimePicker } from '@/features/dispatcher/DispatcherOrderEditScreen';

import {
  clearLogistAssignmentDraft,
  createDefaultLogistAssignmentDraft,
  getCompanyRemainderMinor,
  getEstimatedEndAt,
  getLogistAssignmentDraft,
  parseMoneyToMinor,
  saveLogistAssignmentDraft,
} from './logistAssignmentConditionsModel';
import {
  getAttentionAccessibilityText,
  getAttentionPresentation,
  getSynchronizedActiveAttentionReasons,
} from './logistAttentionModel';
import { canRunLogistAssignmentWizard } from './logistAssignmentActionModel';

type ScreenState = {
  order: OrderDetail | null;
  status: 'loading' | 'not_found' | 'success' | 'error';
  error: Error | null;
};

const operationLabels = {
  cemetery_procession: 'Процесія на кладовище',
  cremation_transit: 'Транзит на кремацію',
  home_carry_out: 'Винос з дому',
  mortuary_pickup: 'Забір у морг',
} as const;

export function LogistAssignmentConditionsScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { getOrder } = useOrders();
  const initialDraft = id
    ? getLogistAssignmentDraft(id) ?? createDefaultLogistAssignmentDraft()
    : createDefaultLogistAssignmentDraft();
  const [durationMinutes, setDurationMinutes] = useState(initialDraft.durationMinutes);
  const [durationPickerVisible, setDurationPickerVisible] = useState(false);
  const [draftDuration, setDraftDuration] = useState({
    hour: Math.floor(initialDraft.durationMinutes / 60),
    minute: initialDraft.durationMinutes % 60,
  });
  const [paymentText, setPaymentText] = useState(
    initialDraft.paymentText,
  );
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [state, setState] = useState<ScreenState>({
    error: null,
    order: null,
    status: 'loading',
  });

  const load = useCallback(async (refresh = false) => {
    if (!id) {
      setState({ error: null, order: null, status: 'not_found' });
      return;
    }

    setState((current) => ({
      error: null,
      order: current.order,
      status: refresh ? 'loading' : current.order ? 'success' : 'loading',
    }));
    try {
      const order = await getOrder(id);
      if (!canRunLogistAssignmentWizard(order)) {
        router.replace(`/(app)/logist/orders/${id}`);
        return;
      }
      setState({ error: null, order, status: 'success' });
    } catch (cause) {
      if (
        (cause as { code?: string; kind?: string })?.code === 'ORDER_NOT_FOUND' ||
        (cause as { kind?: string })?.kind === 'not_found'
      ) {
        setState({ error: null, order: null, status: 'not_found' });
        return;
      }
      setState({
        error: cause instanceof Error ? cause : new Error('Unknown order error'),
        order: null,
        status: 'error',
      });
    }
  }, [getOrder, id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const paymentMinor = useMemo(() => parseMoneyToMinor(paymentText), [paymentText]);
  const estimatedEndAt = state.order
    ? getEstimatedEndAt(state.order.scheduledAt, durationMinutes)
    : null;
  const companyRemainder =
    state.order?.clientPriceMinor != null && paymentMinor != null
      ? getCompanyRemainderMinor(state.order.clientPriceMinor, paymentMinor)
      : null;

  useEffect(() => {
    if (!id) return;
    saveLogistAssignmentDraft(id, {
      durationMinutes,
      executorPaymentMinor: paymentMinor ?? 0,
      paymentText,
      selectedVehicleId: getLogistAssignmentDraft(id)?.selectedVehicleId ?? null,
    });
  }, [durationMinutes, id, paymentMinor, paymentText]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(id
      ? getLogistWizardFallbackHref('conditions', id)
      : getWorkspaceRootHref('logist'));
  }, [id]);
  const cancel = useCallback(() => {
    if (id) {
      clearLogistAssignmentDraft(id);
    }
    goBack();
  }, [goBack, id]);
  const showHelp = useCallback(() => {
    Alert.alert(
      'Умови виконання',
      'Вкажіть орієнтовну тривалість і планову виплату. Ці дані потрібні для перевірки доступності бортів.',
    );
  }, []);
  const continueToVehicles = useCallback(() => {
    if (!id || paymentMinor == null) {
      setPaymentError('Вкажіть планову виплату більше нуля');
      return;
    }

    setPaymentError(null);
    saveLogistAssignmentDraft(id, {
      durationMinutes,
      executorPaymentMinor: paymentMinor,
      paymentText,
      selectedVehicleId: getLogistAssignmentDraft(id)?.selectedVehicleId ?? null,
    });
    Keyboard.dismiss();
    router.push(`/(app)/logist/orders/${id}/vehicles`);
  }, [durationMinutes, id, paymentMinor, paymentText]);
  const openDurationPicker = useCallback(() => {
    setDraftDuration({
      hour: Math.floor(durationMinutes / 60),
      minute: durationMinutes % 60,
    });
    setDurationPickerVisible(true);
  }, [durationMinutes]);
  const confirmDuration = useCallback(() => {
    const nextDuration = draftDuration.hour * 60 + draftDuration.minute;
    if (nextDuration > 0) {
      setDurationMinutes(nextDuration);
    }
    setDurationPickerVisible(false);
  }, [draftDuration]);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            onRefresh={() => void load(true)}
            refreshing={state.status === 'loading' && state.order !== null}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable accessibilityLabel="Назад" accessibilityRole="button" onPress={goBack} style={styles.headerAction}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <View pointerEvents="none" style={styles.headerCopy}>
            <Text style={styles.headerTitle}>Умови виконання</Text>
            <Text style={styles.headerStep}>Крок 1 з 3</Text>
          </View>
          <Pressable accessibilityLabel="Допомога щодо умов виконання" accessibilityRole="button" onPress={showHelp} style={styles.headerAction}>
            <SymbolView name={{ android: 'help_outline', ios: 'questionmark.circle', web: 'help' }} size={21} tintColor={colors.primary} />
          </Pressable>
        </View>

        {state.status === 'loading' && !state.order ? <StateCard loading title="Завантажуємо замовлення…" /> : null}
        {state.status === 'not_found' ? <StateCard action="Повернутися назад" onAction={goBack} title="Замовлення не знайдено" /> : null}
        {state.status === 'error' ? <StateCard action="Спробувати ще раз" onAction={() => void load()} title="Не вдалося завантажити замовлення" /> : null}
        {state.status === 'success' && state.order ? (
          <>
            <OrderSummaryCard order={state.order} />
            <AttentionCard order={state.order} />

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>План виконання</Text>
              <View style={styles.card}>
                <View style={styles.formRow}>
                  <View style={styles.rowIconSoft}>
                    <SymbolView name={{ android: 'schedule', ios: 'clock', web: 'schedule' }} size={18} tintColor={colors.primary} />
                  </View>
                  <Text style={styles.formLabel}>Орієнтовна тривалість</Text>
                  <Pressable accessibilityLabel="Обрати орієнтовну тривалість" accessibilityRole="button" onPress={openDurationPicker} style={styles.durationButton}>
                    <Text style={styles.durationButtonText}>{formatDuration(durationMinutes)}</Text>
                    <SymbolView name={{ android: 'keyboard_arrow_down', ios: 'chevron.down', web: 'keyboard_arrow_down' }} size={16} tintColor={colors.primary} />
                  </Pressable>
                </View>
                <View style={styles.timeline}>
                  <TimelinePoint color={colors.successDot} label="Час подачі" trailing={formatScheduleOffset(state.order.scheduledAt)} value={formatDateTime(state.order.scheduledAt)} />
                  <View style={styles.timelineLine} />
                  <TimelinePoint color={colors.primary} label="Орієнтовне завершення" value={formatDateTime(estimatedEndAt!)} />
                </View>
              </View>
              <View style={styles.infoNotice}>
                <SymbolView name={{ android: 'info', ios: 'info.circle', web: 'info' }} size={17} tintColor={colors.info} />
                <Text style={styles.infoNoticeText}>Цей час використовується для перевірки доступності бортів.</Text>
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Фінансові умови</Text>
              <View style={styles.card}>
                <FinanceRow label="Ціна для клієнта" note="Вказана диспетчером" value={formatMoney(state.order.clientPriceMinor)} />
                <View style={styles.divider} />
                <View style={styles.financeRow}>
                  <View style={styles.financeCopy}>
                    <Text style={styles.financeLabel}>Планова виплата виконавцю</Text>
                    <Text style={styles.financeNote}>Скільки отримає водій за виконання</Text>
                  </View>
                  <View style={[styles.paymentField, paymentError && styles.paymentFieldError]}>
                    <TextInput
                      accessibilityLabel="Планова виплата виконавцю"
                      keyboardType="decimal-pad"
                      onChangeText={(value) => { setPaymentText(value.replace(/[^\d,.\s]/g, '')); setPaymentError(null); }}
                      placeholder="0"
                      placeholderTextColor={colors.textMuted}
                      selectionColor={colors.primary}
                      style={styles.paymentInput}
                      value={paymentText}
                    />
                    <Text style={styles.currency}>₴</Text>
                  </View>
                </View>
                {paymentError ? <Text style={styles.errorText}>{paymentError}</Text> : null}
                <View style={styles.divider} />
                <FinanceRow label="Залишок компанії" note="Розраховується автоматично" tone={companyRemainder != null && companyRemainder < 0 ? 'danger' : 'success'} value={companyRemainder == null ? '—' : formatMoney(companyRemainder)} />
              </View>
            </View>

            <Pressable accessibilityLabel="Підібрати борт" accessibilityRole="button" onPress={continueToVehicles} style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}>
              <SymbolView name={{ android: 'directions_car', ios: 'car', web: 'directions_car' }} size={19} tintColor={colors.onPrimary} />
              <Text style={styles.primaryButtonText}>Підібрати борт</Text>
              <Text style={styles.primaryButtonArrow}>›</Text>
            </Pressable>
            <Pressable accessibilityLabel="Скасувати призначення" accessibilityRole="button" onPress={cancel} style={({ pressed }) => [styles.cancelButton, pressed && styles.buttonPressed]}>
              <Text style={styles.cancelButtonText}>Скасувати</Text>
            </Pressable>
            <DispatcherTimePicker
              hourValues={Array.from({ length: 9 }, (_, value) => value)}
              minuteValues={[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]}
              onClose={() => setDurationPickerVisible(false)}
              onConfirm={confirmDuration}
              onTimeChange={setDraftDuration}
              time={draftDuration}
              title="Орієнтовна тривалість"
              visible={durationPickerVisible}
            />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrderSummaryCard({ order }: { order: OrderDetail }) {
  const activeReasons = getSynchronizedActiveAttentionReasons(order);

  return (
    <View style={styles.orderCard}>
      <View style={styles.orderTopRow}>
        <Text style={styles.orderNumber}>{order.orderNumber}</Text>
        <View style={styles.orderDateCopy}>
          <Text style={styles.orderDate}>{formatDate(order.scheduledAt)}</Text>
          <Text style={[styles.orderTime, activeReasons.length > 0 && styles.orderTimeAttention]}>{formatTime(order.scheduledAt)}</Text>
        </View>
      </View>
      <View style={styles.badges}>
        {activeReasons.length > 0 ? <View style={[styles.badge, styles.attentionBadge]}><SymbolView name={{ android: 'warning_amber', ios: 'exclamationmark.triangle', web: 'warning' }} size={13} tintColor={colors.attentionAccent} /><Text style={styles.attentionBadgeText}>Потребують уваги</Text><Text style={styles.attentionCount}>{activeReasons.length}</Text></View> : null}
        <View style={[styles.badge, order.priority === 'urgent' ? styles.urgentBadge : styles.plannedBadge]}><Text style={order.priority === 'urgent' ? styles.urgentBadgeText : styles.plannedBadgeText}>{order.priority === 'urgent' ? 'Терміново' : 'Планово'}</Text></View>
        <View style={[styles.badge, order.serviceClass === 'vip' ? styles.vipBadge : styles.standardBadge]}><Text style={order.serviceClass === 'vip' ? styles.vipBadgeText : styles.standardBadgeText}>{order.serviceClass === 'vip' ? 'VIP' : 'Стандарт'}</Text></View>
      </View>
      <View style={styles.routeBlock}>
        <RoutePoint color={colors.successDot} value={order.pickupAddress} />
        <View style={styles.routeLine} />
        <RoutePoint color={colors.routeDestination} value={order.destinationAddress} />
      </View>
      <View style={styles.operationRow}>
        <SymbolView name={{ android: 'description', ios: 'doc.text', web: 'description' }} size={17} tintColor={colors.textMuted} />
        <Text style={styles.operationText}>{operationLabels[order.operationType]}</Text>
      </View>
    </View>
  );
}

function AttentionCard({ order }: { order: OrderDetail }) {
  const reasons = getSynchronizedActiveAttentionReasons(order);
  if (reasons.length === 0) return null;

  return (
    <View accessibilityLabel={`Що сталося. ${getAttentionAccessibilityText(reasons)}`} style={styles.attentionCard}>
      <View style={styles.attentionHeading}>
        <SymbolView name={{ android: 'warning_amber', ios: 'exclamationmark.triangle.fill', web: 'warning' }} size={18} tintColor={colors.attentionAccent} />
        <Text style={styles.attentionTitle}>Що сталося</Text>
      </View>
      {reasons.map((reason) => {
        const presentation = getAttentionPresentation(reason);
        const rejection = presentation.urgentDriverRejection;
        return (
          <View key={`${reason.code}-${reason.detectedAt}`} style={styles.attentionReason}>
            <Text style={rejection ? styles.attentionRejectionTitle : styles.attentionReasonTitle}>{presentation.title}</Text>
            <Text style={rejection ? styles.attentionRejectionText : styles.attentionReasonText}>{presentation.description}</Text>
            {rejection ? <DriverRejectionAttentionContent rejection={rejection} /> : presentation.driverComment ? <Text style={styles.attentionReasonComment}>Коментар водія: {presentation.driverComment}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

function DriverRejectionAttentionContent({
  rejection,
}: {
  rejection: NonNullable<ReturnType<typeof getAttentionPresentation>['urgentDriverRejection']>;
}) {
  const vehicleValue = rejection.vehicle.name ?? 'Не вказано';

  return (
    <View style={styles.attentionRejectionDetails}>
      <View style={styles.attentionRejectionDivider} />
      <AttentionRejectionRow
        icon={{ android: 'directions_car', ios: 'car', web: 'directions_car' }}
        label="Борт"
        value={vehicleValue}
      />
      <AttentionRejectionRow
        icon={{ android: 'person', ios: 'person.crop.circle', web: 'person' }}
        label="Водій"
        value={rejection.driverName ?? 'Не вказано'}
      />
      <View style={styles.attentionRejectionDivider} />
      <View style={styles.attentionRejectionReasonRow}>
        <SymbolView name={{ android: 'comment', ios: 'text.bubble', web: 'comment' }} size={22} tintColor={colors.attentionAccent} />
        <Text style={styles.attentionRejectionReasonLabel}>Причина відмови: <Text style={styles.attentionRejectionReasonValue}>{rejection.reason}</Text></Text>
      </View>
    </View>
  );
}

function AttentionRejectionRow({
  icon,
  label,
  value,
}: {
  icon: { android: 'directions_car' | 'person'; ios: 'car' | 'person.crop.circle'; web: 'directions_car' | 'person' };
  label: string;
  value: string;
}) {
  return (
    <View style={styles.attentionRejectionRow}>
      <View style={styles.attentionRejectionIcon}>
        <SymbolView name={icon} size={17} tintColor={colors.attentionAccent} />
      </View>
      <View style={styles.attentionRejectionCopy}>
        <Text style={styles.attentionRejectionLabel}>{label}</Text>
        <Text style={styles.attentionRejectionValue}>{value}</Text>
      </View>
    </View>
  );
}

function RoutePoint({ color, value }: { color: string; value: string }) {
  return <View style={styles.routePoint}><View style={[styles.routeDot, { backgroundColor: color }]} /><Text style={styles.routeText}>{value}</Text></View>;
}

function TimelinePoint({ color, label, trailing, value }: { color: string; label: string; trailing?: string; value: string }) {
  return <View style={styles.timelinePoint}><View style={[styles.timelineDot, { borderColor: color }]}><View style={[styles.timelineDotCore, { backgroundColor: color }]} /></View><View style={styles.timelineCopy}><Text style={styles.timelineLabel}>{label}</Text><Text style={styles.timelineValue}>{value}</Text></View>{trailing ? <View style={styles.timelineTrailing}><Text style={styles.timelineTrailingText}>{trailing}</Text></View> : null}</View>;
}

function FinanceRow({ label, note, tone, value }: { label: string; note: string; tone?: 'danger' | 'success'; value: string }) {
  return <View style={styles.financeRow}><View style={styles.financeCopy}><Text style={styles.financeLabel}>{label}</Text><Text style={styles.financeNote}>{note}</Text></View><Text style={[styles.financeValue, tone === 'success' && styles.financeValueSuccess, tone === 'danger' && styles.financeValueDanger]}>{value}</Text></View>;
}

function StateCard({ action, loading, onAction, title }: { action?: string; loading?: boolean; onAction?(): void; title: string }) {
  return <View style={styles.stateCard}>{loading ? <ActivityIndicator color={colors.primary} /> : null}<Text style={styles.stateTitle}>{title}</Text>{action ? <Pressable accessibilityRole="button" onPress={onAction} style={styles.retryButton}><Text style={styles.retryText}>{action}</Text></Pressable> : null}</View>;
}

const formatDate = (value: string) => new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: 'short', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatTime = (value: string) => new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatDateTime = (value: string) => new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));
const formatDuration = (minutes: number) => minutes < 60 ? `${minutes} хв` : minutes % 60 === 0 ? `${minutes / 60} год` : `${Math.floor(minutes / 60)} год ${minutes % 60} хв`;
const formatScheduleOffset = (scheduledAt: string) => {
  const minutes = Math.max(1, Math.round(Math.abs(new Date(scheduledAt).getTime() - Date.now()) / 60_000));
  return new Date(scheduledAt).getTime() < Date.now()
    ? `Мінус ${formatDuration(minutes)}`
    : `Через ${formatDuration(minutes)}`;
};
const formatMoney = (minor: number | null | undefined) => minor == null ? 'Не вказано' : `${new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 }).format(minor / 100)} ₴`;

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: 12, paddingHorizontal: 16, paddingTop: 8 },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerAction: { zIndex: 1, width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.surface, ...shadows.card },
  backText: { color: colors.primary, fontSize: 31, lineHeight: 34, marginTop: -2 },
  headerCopy: { position: 'absolute', left: 50, right: 50, alignItems: 'center' },
  headerTitle: { color: colors.primary, fontSize: 17, fontWeight: '800' },
  headerStep: { marginTop: 2, color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  orderCard: { borderRadius: 16, backgroundColor: colors.surface, padding: 14, ...shadows.card },
  orderTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  orderNumber: { flex: 1, color: colors.text, fontSize: 21, fontWeight: '800' },
  orderDateCopy: { alignItems: 'flex-end' },
  orderDate: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  orderTime: { marginTop: 2, color: colors.primary, fontSize: 18, fontWeight: '800' },
  orderTimeAttention: { color: colors.attentionAccent },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  badge: { minHeight: 25, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 8 },
  attentionBadge: { backgroundColor: colors.attentionAccentSoft },
  attentionBadgeText: { color: colors.attentionAccent, fontSize: 10, fontWeight: '800' },
  attentionCount: { marginLeft: 2, color: colors.attentionAccent, fontSize: 10, fontWeight: '800' },
  urgentBadge: { backgroundColor: colors.dangerSoft },
  urgentBadgeText: { color: colors.dangerStrong, fontSize: 10, fontWeight: '800' },
  plannedBadge: { backgroundColor: colors.infoSoft },
  plannedBadgeText: { color: colors.info, fontSize: 10, fontWeight: '800' },
  vipBadge: { backgroundColor: colors.vipSoft },
  vipBadgeText: { color: colors.vipText, fontSize: 10, fontWeight: '800' },
  standardBadge: { backgroundColor: colors.surfaceMuted },
  standardBadgeText: { color: colors.textSecondary, fontSize: 10, fontWeight: '800' },
  routeBlock: { marginTop: 13, paddingVertical: 3 },
  routePoint: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  routeDot: { width: 9, height: 9, borderRadius: 9, marginTop: 5 },
  routeLine: { width: 2, height: 13, marginLeft: 3.5, backgroundColor: colors.border },
  routeText: { flex: 1, color: colors.textSecondary, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  operationRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, borderTopWidth: 1, borderTopColor: colors.borderSubtle, paddingTop: 11 },
  operationText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  attentionCard: { borderWidth: 1, borderColor: colors.attentionAccent, borderLeftWidth: 7, borderRadius: 15, backgroundColor: colors.attentionAccentSoft, padding: 13 },
  attentionHeading: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  attentionTitle: { color: colors.attentionAccent, fontSize: 14, fontWeight: '800' },
  attentionReason: { marginTop: 8 },
  attentionReasonTitle: { color: colors.text, fontSize: 12, fontWeight: '800' },
  attentionReasonText: { marginTop: 3, color: colors.textSecondary, fontSize: 11, fontWeight: '600', lineHeight: 16 },
  attentionReasonComment: { color: colors.textSecondary, fontSize: 11, fontStyle: 'italic', lineHeight: 16, marginTop: 4 },
  attentionRejectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800', lineHeight: 24 },
  attentionRejectionText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', lineHeight: 19, marginTop: 5 },
  attentionRejectionDetails: { gap: 12, marginTop: 14 },
  attentionRejectionDivider: { backgroundColor: colors.attentionAccent, height: 1, opacity: 0.22 },
  attentionRejectionRow: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  attentionRejectionIcon: { alignItems: 'center', backgroundColor: colors.warningAccentSoft, borderRadius: 16, height: 60, justifyContent: 'center', width: 60 },
  attentionRejectionCopy: { flex: 1 },
  attentionRejectionLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  attentionRejectionValue: { color: colors.text, flexShrink: 1, fontSize: 17, fontWeight: '800', lineHeight: 23, marginTop: 1 },
  attentionRejectionReasonRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 12 },
  attentionRejectionReasonLabel: { color: colors.textSecondary, flex: 1, fontSize: 13, fontWeight: '600', lineHeight: 22, paddingTop: 1 },
  attentionRejectionReasonValue: { color: colors.attentionAccent, fontWeight: '800' },
  section: { gap: 8 },
  sectionTitle: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  card: { borderRadius: 15, backgroundColor: colors.surface, paddingHorizontal: 14, paddingVertical: 5, ...shadows.card },
  formRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowIconSoft: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.primarySofter },
  formLabel: { flex: 1, color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  durationButton: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 10, backgroundColor: colors.surfaceMuted, paddingHorizontal: 10, paddingVertical: 9 },
  durationButtonText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  timeline: { borderTopWidth: 1, borderTopColor: colors.borderSubtle, paddingVertical: 12 },
  timelinePoint: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timelineCopy: { flex: 1 },
  timelineDot: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 13 },
  timelineDotCore: { width: 7, height: 7, borderRadius: 7 },
  timelineLine: { width: 2, height: 14, marginLeft: 12, backgroundColor: colors.border },
  timelineLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  timelineValue: { marginTop: 2, color: colors.text, fontSize: 12, fontWeight: '800' },
  timelineTrailing: { borderRadius: 8, backgroundColor: colors.attentionAccentSoft, paddingHorizontal: 8, paddingVertical: 5 },
  timelineTrailingText: { color: colors.attentionAccent, fontSize: 9, fontWeight: '800' },
  infoNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 13, backgroundColor: colors.infoSofter, padding: 11 },
  infoNoticeText: { flex: 1, color: colors.info, fontSize: 10, fontWeight: '700', lineHeight: 15 },
  financeRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  financeCopy: { flex: 1 },
  financeLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  financeNote: { marginTop: 2, color: colors.textMuted, fontSize: 10, fontWeight: '600' },
  financeValue: { color: colors.text, fontSize: 14, fontWeight: '800' },
  financeValueSuccess: { color: colors.success },
  financeValueDanger: { color: colors.danger },
  divider: { height: 1, backgroundColor: colors.borderSubtle },
  paymentField: { width: 116, minHeight: 40, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface, paddingHorizontal: 10 },
  paymentFieldError: { borderColor: colors.danger },
  paymentInput: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800', textAlign: 'right', paddingVertical: 8 },
  currency: { marginLeft: 6, color: colors.primary, fontSize: 13, fontWeight: '800' },
  errorText: { marginTop: -4, paddingBottom: 8, color: colors.danger, fontSize: 10, fontWeight: '700', textAlign: 'right' },
  primaryButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderRadius: 15, backgroundColor: colors.primary, paddingHorizontal: 16, ...shadows.card },
  primaryButtonText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  primaryButtonArrow: { position: 'absolute', right: 17, color: colors.onPrimary, fontSize: 25, lineHeight: 27 },
  cancelButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 15, backgroundColor: colors.surface },
  cancelButtonText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  buttonPressed: { opacity: 0.84 },
  stateCard: { alignItems: 'center', gap: 10, marginTop: 18, borderRadius: 15, backgroundColor: colors.surface, padding: 24, ...shadows.card },
  stateTitle: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  retryButton: { borderRadius: 10, backgroundColor: colors.primary, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: colors.onPrimary, fontSize: 11, fontWeight: '800' },
});
