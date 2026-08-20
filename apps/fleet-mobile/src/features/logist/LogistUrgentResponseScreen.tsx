import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BreakdownReason, UrgentRejectionReason } from '@project-fleet/shared';

import { colors, shadows } from '@/constants/theme';
import { ConfirmModal } from '@/features/driver/components/ConfirmModal';
import { ReasonPickerModal } from '@/features/driver/components/ReasonPickerModal';
import { breakdownReasonOptions } from '@/features/fleet/breakdownReasons';
import type { OrderAttentionReason, OrderDetail } from '@/services/orders/ordersModel';
import { useAppServices } from '@/state/AppServicesProvider';
import { useFleet } from '@/state/FleetProvider';
import { useOrders } from '@/state/OrdersProvider';

import {
  getAttentionPresentation,
} from './logistAttentionModel';
import {
  getLatestUrgentResponseReason,
  isUrgentResponseOrder,
} from './logistUrgentResponseModel';
import { isConfirmedUrgentAssignment } from './logistUrgentAcceptedModel';
import { isPendingUrgentAssignment } from './logistUrgentWaitingModel';

type ScreenState = { order: OrderDetail | null; status: 'loading' | 'success' };

type PreviewRejectionReason = Exclude<UrgentRejectionReason, 'cannot_complete'>;

const urgentResponseIdentityCodes = new Set<OrderAttentionReason['code']>([
  'driver_confirmation_timeout',
  'driver_rejected',
  'resource_unavailable',
]);

const getResponseDataScore = (order: Pick<OrderDetail, 'attentionReasons'>) => {
  const reason = [...(order.attentionReasons ?? [])]
    .filter((candidate) => candidate.resolvedAt === null && urgentResponseIdentityCodes.has(candidate.code))
    .sort((left, right) => Date.parse(right.detectedAt) - Date.parse(left.detectedAt))[0];
  if (!reason?.details) return 0;
  return [
    'driverName',
    'driverRejectionReason',
    'vehicleBoardNumber',
    'vehicleModel',
    'vehiclePlateNumber',
  ].reduce((score, key) => score + (typeof reason.details?.[key] === 'string' ? 1 : 0), 0);
};

const rejectionOptions = [
  { value: 'timeout', label: 'Таймаут підтвердження' },
  { value: 'cannot_arrive_on_time', label: 'Не встигаю до часу подачі' },
  { value: 'order_conditions_mismatch', label: 'Умови замовлення не підходять' },
  { value: 'driver_unavailable', label: 'Не можу виконати зараз' },
  { value: 'vehicle_problem', label: 'Проблема з бортом' },
  { value: 'other', label: 'Інша причина' },
] as const satisfies readonly { value: PreviewRejectionReason; label: string }[];

const vehicleClassDisplayLabels = new Set(['Стандартний', 'Стандарт', 'VIP']);

const isVehicleName = (value?: string | null): value is string =>
  Boolean(value?.trim()) && !vehicleClassDisplayLabels.has(value!.trim());

export function LogistUrgentResponseScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const { preview } = useLocalSearchParams<{ preview?: string | string[] }>();
  const { rejectedBoard, rejectedDriver, rejectedVehicleModel } = useLocalSearchParams<{
    rejectedBoard?: string | string[];
    rejectedDriver?: string | string[];
    rejectedVehicleModel?: string | string[];
  }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const previewRequested = (Array.isArray(preview) ? preview[0] : preview) === '1';
  const previousBoard = Array.isArray(rejectedBoard) ? rejectedBoard[0] : rejectedBoard;
  const previousDriver = Array.isArray(rejectedDriver) ? rejectedDriver[0] : rejectedDriver;
  const previousVehicleModel = Array.isArray(rejectedVehicleModel)
    ? rejectedVehicleModel[0]
    : rejectedVehicleModel;
  const insets = useSafeAreaInsets();
  const { config, mockScenario } = useAppServices();
  const { detailsById, getOrder, timeoutPendingUrgentAssignment } = useOrders();
  const { shifts, users } = useFleet();
  const [state, setState] = useState<ScreenState>({ order: null, status: 'loading' });
  const [continueModalVisible, setContinueModalVisible] = useState(false);
  const [reasonPickerVisible, setReasonPickerVisible] = useState(false);
  const [selectedReason, setSelectedReason] = useState<PreviewRejectionReason | null>(null);
  const [previewComment, setPreviewComment] = useState('');
  const [breakdownPickerVisible, setBreakdownPickerVisible] = useState(false);
  const [breakdownConfirmationVisible, setBreakdownConfirmationVisible] = useState(false);
  const [breakdownReason, setBreakdownReason] = useState<BreakdownReason | null>(null);
  const [breakdownComment, setBreakdownComment] = useState('');
  const [previewApplying, setPreviewApplying] = useState(false);

  const liveOrder = id ? detailsById[id] : undefined;
  const order = [state.status === 'success' ? state.order : null, liveOrder]
    .filter((candidate): candidate is OrderDetail => Boolean(candidate))
    .reduce<OrderDetail | null>((current, candidate) => {
      if (!current) return candidate;
      const currentVersion = current.version ?? 0;
      const candidateVersion = candidate.version ?? 0;
      if (candidateVersion !== currentVersion) {
        return candidateVersion > currentVersion ? candidate : current;
      }
      return getResponseDataScore(candidate) > getResponseDataScore(current) ? candidate : current;
    }, null);

  const returnToQueue = useCallback(() => {
    router.dismissTo('/(app)/logist');
  }, []);

  const openDetails = useCallback(() => {
    if (id) {
      router.replace(`/(app)/logist/orders/${id}`);
      return;
    }
    returnToQueue();
  }, [id, returnToQueue]);

  const load = useCallback(async () => {
    if (!id) {
      returnToQueue();
      return;
    }
    try {
      const next = await getOrder(id);
      if (isUrgentResponseOrder(next)) {
        setState({ order: next, status: 'success' });
        return;
      }
      if (isPendingUrgentAssignment(next)) {
        if (previewRequested && config.apiMode !== 'http') {
          setState({ order: next, status: 'success' });
          return;
        }
        router.replace(`/(app)/logist/orders/${id}/waiting`);
        return;
      }
      if (isConfirmedUrgentAssignment(next)) {
        router.replace(`/(app)/logist/orders/${id}/accepted`);
        return;
      }
      openDetails();
    } catch {
      returnToQueue();
    }
  }, [config.apiMode, getOrder, id, openDetails, previewRequested, returnToQueue]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const responseReason = order ? getLatestUrgentResponseReason(order) : null;
  const currentDriver = order?.assignedVehicle
    ? (() => {
      const shift = shifts.find((item) => item.vehicleId === order.assignedVehicle?.id && item.status === 'active');
      return shift ? users.find((user) => user.id === shift.driverId) ?? null : null;
    })()
    : null;
  const isPreview = previewRequested
    && config.apiMode !== 'http'
    && Boolean(order && isPendingUrgentAssignment(order));
  const selectedReasonLabel = rejectionOptions.find((option) => option.value === selectedReason)?.label ?? 'Оберіть причину';
  const responseTitle = responseReason?.code === 'driver_confirmation_timeout'
    ? 'Час очікування вичерпано'
    : responseReason?.code === 'resource_unavailable'
      ? 'Проблема з бортом'
      : 'Водій не підтвердив замовлення';
  const actualSummary = responseReason?.summary ?? 'Водій не підтвердив готовність до виконання замовлення.';
  const responsePresentation = responseReason ? getAttentionPresentation(responseReason) : null;
  const shouldShowResponseIdentity = responseReason ? urgentResponseIdentityCodes.has(responseReason.code) : false;
  const rejectedVehicle = responsePresentation?.rejectedVehicle;
  const rejectedDriverName = responsePresentation?.driverName
    ?? previousDriver
    ?? (shouldShowResponseIdentity ? order?.activeVehicleShift?.driver.name : null)
    ?? null;
  const vehicleModelCandidate = [
    rejectedVehicle?.model,
    previousVehicleModel,
    order?.assignedVehicle?.model,
  ].find(isVehicleName);
  const displayedRejectedVehicleModel = shouldShowResponseIdentity
    ? vehicleModelCandidate
      ?? rejectedVehicle?.boardNumber
      ?? previousBoard
      ?? order?.assignedVehicle?.plateNumber
      ?? 'Борт не вказано'
    : null;

  const openVehicleChoice = useCallback(() => {
    if (!id) return;
    setContinueModalVisible(false);
    router.push(`/(app)/logist/orders/${id}/vehicles`);
  }, [id]);

  const openConditions = useCallback(() => {
    if (!id) return;
    setContinueModalVisible(false);
    router.push(`/(app)/logist/orders/${id}/conditions`);
  }, [id]);

  const applyPreviewRejection = useCallback(async () => {
    if (!id || !order || !isPreview || !selectedReason || !mockScenario || !currentDriver) return;
    setPreviewApplying(true);
    try {
      const updated = selectedReason === 'timeout'
        ? await timeoutPendingUrgentAssignment(id, {
          expectedVersion: order.version ?? 1,
          idempotencyKey: `preview-timeout-urgent-${id}-${order.version ?? 1}`,
        })
        : await mockScenario.rejectUrgentAssignment(
          id,
          selectedReason,
          previewComment.trim() || null,
          currentDriver.fullName,
          currentDriver.id,
        );
      setState({ order: updated, status: 'success' });
    } finally {
      setPreviewApplying(false);
    }
  }, [currentDriver, id, isPreview, mockScenario, order, previewComment, selectedReason, timeoutPendingUrgentAssignment]);

  const applyPreviewBreakdown = useCallback(async () => {
    if (!id || !order || !isPreview || !breakdownReason || !mockScenario || !currentDriver) return;
    setBreakdownConfirmationVisible(false);
    setPreviewApplying(true);
    try {
      const updated = await mockScenario.rejectUrgentAssignmentForVehicleBreakdown(id, {
        breakdownComment: breakdownComment.trim() || null,
        breakdownReason,
        driver: { id: currentDriver.id, name: currentDriver.fullName, role: 'driver' },
      });
      setState({ order: updated, status: 'success' });
    } finally {
      setPreviewApplying(false);
    }
  }, [breakdownComment, breakdownReason, currentDriver, id, isPreview, mockScenario, order]);

  if (!order) {
    return <SafeAreaView style={styles.safeArea}><View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.loadingText}>Перевіряємо результат відмови…</Text></View></SafeAreaView>;
  }

  return <>
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.page}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 190 + insets.bottom }]} showsVerticalScrollIndicator={false}>
          <View style={styles.hero}>
            <View style={styles.iconCircle}>
              <SymbolView name={{ android: 'schedule', ios: 'clock', web: 'schedule' }} size={38} tintColor={colors.attentionAccent} />
            </View>
            <Text style={styles.title}>{responseTitle}</Text>
            <Text style={styles.subtitle}>{actualSummary}</Text>
          </View>

          {shouldShowResponseIdentity ? <View accessibilityLabel="Борт і водій, які відмовилися від замовлення" style={styles.rejectionCard}>
            <View style={styles.rejectionInfoRow}>
              <View style={styles.rejectionRowIcon}>
                <SymbolView name={{ android: 'directions_car', ios: 'car', web: 'directions_car' }} size={20} tintColor={colors.primary} />
              </View>
              <Text style={styles.rejectionRowLabel}>Борт:</Text>
              <Text style={styles.rejectionRowValue} numberOfLines={1}>{displayedRejectedVehicleModel}</Text>
            </View>

            <View style={styles.rejectionInfoRow}>
              <View style={styles.rejectionRowIcon}>
                <SymbolView name={{ android: 'person', ios: 'person.crop.circle', web: 'person' }} size={20} tintColor={colors.primary} />
              </View>
              <Text style={styles.rejectionRowLabel}>Водій:</Text>
              <Text style={styles.rejectionRowValue} numberOfLines={2}>{rejectedDriverName ?? 'Не вказано'}</Text>
            </View>

            {responsePresentation?.driverComment && !actualSummary.includes(responsePresentation.driverComment) ? <Text style={styles.refusalComment}>Коментар водія: {responsePresentation.driverComment}</Text> : null}
          </View> : null}

          {isPreview ? <View style={styles.previewCard}><Text style={styles.cardTitle}>Симуляція відповіді водія</Text><Text style={styles.previewText}>Оберіть причину, щоб показати backend-розробнику повний результат невзяття замовлення.</Text><Pressable accessibilityRole="button" onPress={() => setReasonPickerVisible(true)} style={styles.reasonSelect}><Text style={styles.reasonSelectText}>{selectedReasonLabel}</Text><Text style={styles.reasonChevron}>⌄</Text></Pressable>{selectedReason ? <Text style={styles.selectedReasonText}>Причина: {selectedReasonLabel}{selectedReason === 'other' && previewComment.trim() ? ` · ${previewComment.trim()}` : ''}</Text> : null}<Pressable accessibilityRole="button" disabled={!selectedReason || selectedReason === 'vehicle_problem' || previewApplying} onPress={() => void applyPreviewRejection()} style={[styles.applyButton, (!selectedReason || selectedReason === 'vehicle_problem' || previewApplying) && styles.applyButtonDisabled]}><Text style={styles.applyButtonText}>{previewApplying ? 'Застосування…' : 'Застосувати відмову'}</Text></Pressable></View> : null}

          <View style={styles.nextCard}>
            <View style={styles.nextCardContent}>
              <View style={styles.rejectionRowIcon}>
                <SymbolView name={{ android: 'assignment_return', ios: 'arrow.uturn.backward.circle', web: 'assignment_return' }} size={20} tintColor={colors.primary} />
              </View>
              <View style={styles.nextCardCopy}>
                <Text style={styles.cardTitle}>Що далі?</Text>
                <Text style={styles.nextText}>Замовлення повернено в чергу для нового призначення.</Text>
                <Text style={styles.nextText}>Ви можете перевірити умови та призначити інший борт.</Text>
              </View>
            </View>
          </View>

        </ScrollView>

        <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
          <Pressable accessibilityRole="button" onPress={() => setContinueModalVisible(true)} style={styles.primaryButton}><Text style={styles.primaryButtonText}>Вибрати інший борт</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={returnToQueue} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Повернутися до черги</Text></Pressable>
        </View>
      </View>
    </SafeAreaView>

    <ConfirmModal
      cancelLabel="До вибору борта"
      confirmLabel="До умов виконання"
      description="Попереднє призначення завершено. Замовлення потрібно закріпити за іншим бортом. Збережені тривалість і планова виплата залишилися в чернетці. Перевірте умови або одразу оберіть доступний борт."
      onCancel={openVehicleChoice}
      onConfirm={openConditions}
      onDismiss={() => setContinueModalVisible(false)}
      title="Як продовжити?"
      visible={continueModalVisible}
    />
    <ReasonPickerModal<PreviewRejectionReason>
      comment={previewComment}
      confirmLabel="Зберегти причину"
      description="Причина буде використана тільки після натискання «Застосувати відмову»."
      onCancel={() => setReasonPickerVisible(false)}
      onChangeComment={setPreviewComment}
      onConfirm={() => setReasonPickerVisible(false)}
      onSelect={(reason) => {
        setSelectedReason(reason);
        if (reason !== 'other') setPreviewComment('');
        if (reason === 'vehicle_problem') {
          setReasonPickerVisible(false);
          setBreakdownPickerVisible(true);
        }
      }}
      options={rejectionOptions}
      selectedReason={selectedReason}
      title="Причина невзяття"
      visible={isPreview && reasonPickerVisible}
    />
    <ReasonPickerModal<BreakdownReason>
      comment={breakdownComment}
      confirmLabel="Продовжити"
      description="Після підтвердження борт стане несправним, зміна завершиться, а замовлення повернеться логісту."
      onCancel={() => setBreakdownPickerVisible(false)}
      onChangeComment={setBreakdownComment}
      onConfirm={() => {
        setBreakdownPickerVisible(false);
        setBreakdownConfirmationVisible(true);
      }}
      onSelect={(reason) => {
        setBreakdownReason(reason);
        if (reason !== 'other') setBreakdownComment('');
      }}
      options={breakdownReasonOptions}
      selectedReason={breakdownReason}
      title="Що сталося з бортом?"
      visible={isPreview && breakdownPickerVisible}
    />
    <ConfirmModal
      cancelLabel="Повернутися"
      confirmLabel="Підтвердити поломку"
      description="Борт буде переведено в ремонт, зміна завершиться, а термінове замовлення повернеться логісту для нового призначення."
      destructive
      onCancel={() => setBreakdownConfirmationVisible(false)}
      onConfirm={() => void applyPreviewBreakdown()}
      title="Підтвердити проблему з бортом?"
      visible={isPreview && breakdownConfirmationVisible}
    />
  </>;
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.canvas, flex: 1 },
  page: { flex: 1 },
  content: { gap: 16, padding: 16 },
  hero: { alignItems: 'center', paddingHorizontal: 14, paddingTop: 14 },
  iconCircle: { alignItems: 'center', backgroundColor: colors.attentionAccentSoft, borderColor: colors.attentionAccent, borderRadius: 42, borderWidth: 2, height: 84, justifyContent: 'center', width: 84 },
  title: { color: colors.primary, fontSize: 22, fontWeight: '800', marginTop: 16, textAlign: 'center' },
  subtitle: { color: colors.textSecondary, fontSize: 14, fontWeight: '600', lineHeight: 21, marginTop: 7, textAlign: 'center' },
  refusalComment: { color: colors.textSecondary, fontSize: 12, fontStyle: 'italic', lineHeight: 18, marginTop: 4, textAlign: 'center' },
  rejectionCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 18, borderWidth: 1, gap: 2, padding: 8, ...shadows.card },
  rejectionInfoRow: { alignItems: 'center', flexDirection: 'row', gap: 6, minHeight: 38 },
  rejectionRowIcon: { alignItems: 'center', backgroundColor: colors.primarySofter, borderRadius: 10, height: 34, justifyContent: 'center', width: 40 },
  rejectionRowLabel: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  rejectionRowValue: { color: colors.primary, flex: 1, fontSize: 15, fontWeight: '800', lineHeight: 20 },
  nextCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 18, borderWidth: 1, padding: 8, ...shadows.card },
  nextCardContent: { alignItems: 'flex-start', flexDirection: 'row', gap: 6 },
  nextCardCopy: { flex: 1, gap: 7 },
  previewCard: { backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 16, borderWidth: 1, gap: 10, padding: 16 },
  previewText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  reasonSelect: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 46, paddingHorizontal: 13 },
  reasonSelectText: { color: colors.primary, flex: 1, fontSize: 13, fontWeight: '800' },
  reasonChevron: { color: colors.primary, fontSize: 22, fontWeight: '800' },
  selectedReasonText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  applyButton: { alignItems: 'center', backgroundColor: colors.danger, borderRadius: 12, justifyContent: 'center', minHeight: 45, paddingHorizontal: 12 },
  applyButtonDisabled: { opacity: 0.5 },
  applyButtonText: { color: colors.surface, fontSize: 13, fontWeight: '800' },
  cardTitle: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  nextText: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  footer: { backgroundColor: colors.canvas, borderTopColor: colors.borderSubtle, borderTopWidth: 1, bottom: 0, gap: 8, left: 0, paddingHorizontal: 16, paddingTop: 10, position: 'absolute', right: 0, ...shadows.floating },
  primaryButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 13, justifyContent: 'center', minHeight: 49 },
  primaryButtonText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  secondaryButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 44 },
  secondaryButtonText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  loading: { alignItems: 'center', flex: 1, gap: 12, justifyContent: 'center', padding: 24 },
  loadingText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
});
