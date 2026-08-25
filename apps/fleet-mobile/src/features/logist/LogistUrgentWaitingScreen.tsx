import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import { classLabels, formatDate, formatTime } from '@/features/dispatcher/orderPresentation';
import { ConfirmModal } from '@/features/driver/components/ConfirmModal';
import type { OrderDetail } from '@/services/orders/ordersModel';
import { useAppServices } from '@/state/AppServicesProvider';
import { useFleet } from '@/state/FleetProvider';
import { useOrders } from '@/state/OrdersProvider';

import { isConfirmedUrgentAssignment } from './logistUrgentAcceptedModel';
import { isUrgentResponseOrder } from './logistUrgentResponseModel';
import { formatUrgentWaitingCountdown, getUrgentWaitingSeconds, isPendingUrgentAssignment } from './logistUrgentWaitingModel';

export function LogistUrgentWaitingScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { config, mockScenario } = useAppServices();
  const { detailsById, getOrder, timeoutPendingUrgentAssignment, cancelPendingUrgentAssignment } = useOrders();
  const { shifts, users } = useFleet();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [isSimulatingAcceptance, setIsSimulatingAcceptance] = useState(false);
  const timeoutStarted = useRef(false);
  const waitingLoaded = useRef(false);
  const confirmedNavigationOrderId = useRef<string | null>(null);
  const responseNavigationKey = useRef<string | null>(null);

  const liveOrder = id ? detailsById[id] : undefined;
  const displayedOrder = liveOrder ?? order;

  const returnToOrder = useCallback(() => {
    if (id) router.replace(`/(app)/logist/orders/${id}`);
    else router.replace('/(app)/logist');
  }, [id]);

  const backToWork = useCallback(() => {
    router.dismissTo('/(app)/logist?tab=work');
  }, []);

  const exitToQueue = useCallback(() => {
    router.dismissTo('/(app)/logist');
  }, []);

  const openAccepted = useCallback((candidate: OrderDetail) => {
    if (!id || !isConfirmedUrgentAssignment(candidate)) {
      return false;
    }
    // The waiting screen remains mounted underneath the result route. Its
    // background polling can therefore observe the same confirmation again;
    // navigate only once for this order, regardless of a later detail refresh.
    if (confirmedNavigationOrderId.current === id) {
      return true;
    }
    confirmedNavigationOrderId.current = id;
    router.replace(`/(app)/logist/orders/${id}/accepted`);
    return true;
  }, [id]);

  const openResponse = useCallback((candidate: OrderDetail) => {
    if (!id || !isUrgentResponseOrder(candidate)) return false;
    const navigationKey = `${id}:response:${candidate.version ?? candidate.updatedAt ?? 'response'}`;
    if (responseNavigationKey.current === navigationKey) return true;
    responseNavigationKey.current = navigationKey;
    // A refusal clears the active assignment in the order response. Preserve
    // the waiting-step snapshot in route params so the result can still name
    // the exact board and driver even if an older HTTP backend has not yet
    // added these fields to attentionReasons.details.
    const previousVehicle = order?.assignedVehicle;
    const previousDriverName = order?.activeVehicleShift?.driver.name
      ?? (previousVehicle
        ? (() => {
          const shift = shifts.find((item) => item.vehicleId === previousVehicle.id && item.status === 'active');
          return shift ? users.find((user) => user.id === shift.driverId)?.fullName ?? null : null;
        })()
        : null);
    // The waiting step is no longer valid after the driver rejected or timed
    // out. Replace it so the Back button cannot reopen a closed waiting step.
    router.replace({
      pathname: '/(app)/logist/orders/[orderId]/urgent-response',
      params: {
        orderId: id,
        ...(previousVehicle?.boardNumber ? { rejectedBoard: previousVehicle.boardNumber } : {}),
        ...(previousVehicle?.model ? { rejectedVehicleModel: previousVehicle.model } : {}),
        ...(previousDriverName ? { rejectedDriver: previousDriverName } : {}),
      },
    });
    return true;
  }, [id, order, shifts, users]);

  const load = useCallback(async () => {
    if (!id) return returnToOrder();
    try {
      const next = await getOrder(id);
      if (openAccepted(next)) {
        return;
      }
      if (openResponse(next)) {
        return;
      }
      if (!isPendingUrgentAssignment(next)) return returnToOrder();
      waitingLoaded.current = true;
      setNow(Date.now());
      setOrder(next);
    } catch {
      // Keep an already loaded waiting screen visible during a transient
      // network failure; the next poll will retry the state transition.
      if (!waitingLoaded.current) returnToOrder();
    }
  }, [getOrder, id, openAccepted, openResponse, returnToOrder]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    if (liveOrder) {
      if (!openAccepted(liveOrder)) {
        openResponse(liveOrder);
      }
    }
  }, [liveOrder, openAccepted, openResponse]);
  useEffect(() => {
    // The driver may reject the assignment on another device. The regular
    // OrdersStore refresh is intentionally slower, so refresh this active
    // waiting step directly and navigate as soon as the response appears.
    const interval = setInterval(() => {
      void load();
    }, 2_000);
    return () => clearInterval(interval);
  }, [load]);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, []);

  const currentDriver = useMemo(() => {
    if (!displayedOrder?.assignedVehicle) return null;
    if (displayedOrder.activeVehicleShift?.driver) {
      return {
        fullName: displayedOrder.activeVehicleShift.driver.name,
        id: displayedOrder.activeVehicleShift.driver.id,
        phone: null,
      };
    }
    const shift = shifts.find((item) => item.vehicleId === displayedOrder.assignedVehicle?.id && item.status === 'active');
    return shift ? users.find((user) => user.id === shift.driverId) ?? null : null;
  }, [displayedOrder, shifts, users]);
  const deadline = displayedOrder?.assignment?.confirmationExpiresAt ?? null;
  const seconds = deadline && now !== null ? getUrgentWaitingSeconds(deadline, now) : 0;

  useEffect(() => {
    if (!id || !displayedOrder || !deadline || now === null || seconds > 0 || timeoutStarted.current) return;
    timeoutStarted.current = true;
    void timeoutPendingUrgentAssignment(id, {
      expectedVersion: displayedOrder.version ?? 1,
      idempotencyKey: `timeout-urgent-${id}-${displayedOrder.version ?? 1}`,
    }).then((updated) => openResponse(updated)).catch(async () => {
      timeoutStarted.current = false;
      try {
        const latest = await getOrder(id);
        if (!isPendingUrgentAssignment(latest)) {
          openResponse(latest);
        }
      } catch {
        // Keep the waiting screen visible when the refresh also fails.
      }
    });
  }, [deadline, displayedOrder, getOrder, id, now, openResponse, seconds, timeoutPendingUrgentAssignment]);

  const requestCancel = useCallback(() => {
    if (!id || !displayedOrder) return;
    setCancelModalVisible(true);
  }, [displayedOrder, id]);

  const confirmCancel = useCallback(() => {
    if (!id || !displayedOrder) return;
    setCancelModalVisible(false);
    void cancelPendingUrgentAssignment(id, {
      expectedVersion: displayedOrder.version ?? 1,
      idempotencyKey: `cancel-urgent-${id}-${displayedOrder.version ?? 1}`,
    }).then(() => router.dismissTo('/(app)/logist')).catch(() => undefined);
  }, [cancelPendingUrgentAssignment, displayedOrder, id]);

  const callDriver = useCallback(() => {
    const phone = currentDriver?.phone;
    if (phone) void Linking.openURL(`tel:${phone.replace(/\s/g, '')}`);
  }, [currentDriver?.phone]);

  const canSimulateDriverResponse = config.apiMode !== 'http' && Boolean(mockScenario);
  const simulateAcceptance = useCallback(async () => {
    if (!id || !currentDriver || !mockScenario || !canSimulateDriverResponse) return;
    setIsSimulatingAcceptance(true);
    try {
      const updated = await mockScenario.confirmUrgentAssignment(id, currentDriver.fullName);
      openAccepted(updated);
    } finally {
      setIsSimulatingAcceptance(false);
    }
  }, [canSimulateDriverResponse, currentDriver, id, mockScenario, openAccepted]);

  const openRejectionSimulation = useCallback(() => {
    if (!id || !canSimulateDriverResponse) return;
    router.push({
      pathname: '/(app)/logist/orders/[orderId]/urgent-response',
      params: { orderId: id, preview: '1' },
    });
  }, [canSimulateDriverResponse, id]);

  if (!displayedOrder || !deadline || !displayedOrder.assignedVehicle) return <SafeAreaView style={styles.safeArea} />;
  return <><SafeAreaView edges={['top']} style={styles.safeArea}><View style={styles.page}>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 196 + insets.bottom }]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}><Pressable accessibilityLabel="Назад до роботи" onPress={backToWork} style={[styles.headerButton, styles.backButton]}><Text style={styles.back}>‹</Text></Pressable><Text style={styles.orderNumber}>{displayedOrder.orderNumber}</Text><View style={styles.headerButton} /></View>
      <View accessibilityRole="alert" style={styles.waitingCard}><View><Text style={styles.waitingTitle}>Очікує підтвердження</Text><Text style={styles.waitingCopy}>Водій має підтвердити готовність до {formatTime(deadline)}</Text></View><Text style={styles.countdown}>{formatUrgentWaitingCountdown(seconds)}</Text></View>
      <View style={styles.assignmentCard}><Text style={styles.cardTitle}>Призначено</Text><View style={styles.boardRow}><SymbolView name={{ android: 'directions_car', ios: 'car', web: 'directions_car' }} size={24} tintColor={colors.primary} /><View style={styles.boardCopy}><Text style={styles.board}>{displayedOrder.assignedVehicle.boardNumber}</Text><Text style={styles.plate}>{displayedOrder.assignedVehicle.plateNumber ?? 'Номер не вказано'}</Text></View><Text style={styles.class}>{classLabels[displayedOrder.serviceClass]}</Text></View><View style={styles.divider} /><View style={styles.driverRow}><SymbolView name={{ android: 'person', ios: 'person.crop.circle', web: 'person' }} size={23} tintColor={colors.textMuted} /><View style={styles.driverCopy}><Text style={styles.meta}>Водій</Text><Text style={styles.driver}>{currentDriver?.fullName ?? 'Немає активної зміни'}</Text></View><Pressable accessibilityLabel="Зателефонувати водію" accessibilityState={{ disabled: !currentDriver?.phone }} disabled={!currentDriver?.phone} onPress={callDriver} style={[styles.callButton, !currentDriver?.phone && styles.callButtonDisabled]}><SymbolView name={{ android: 'phone', ios: 'phone', web: 'phone' }} size={19} tintColor={currentDriver?.phone ? colors.primary : colors.textMuted} /></Pressable></View><View style={styles.divider} /><View><Text style={styles.meta}>Подача</Text><Text style={styles.pickup}>{formatDate(displayedOrder.scheduledAt)} · {formatTime(displayedOrder.scheduledAt)}</Text></View></View>
      {canSimulateDriverResponse ? <View style={styles.demoCard}><Text style={styles.demoTitle}>Демо-відповідь водія</Text><Text style={styles.demoCopy}>Для зустрічі можна показати обидва наступні екрани без HTTP-запиту.</Text><Pressable accessibilityLabel="Симулювати підтвердження водія" disabled={isSimulatingAcceptance} onPress={() => void simulateAcceptance()} style={[styles.demoAcceptButton, isSimulatingAcceptance && styles.demoButtonDisabled]}><Text style={styles.demoAcceptText}>{isSimulatingAcceptance ? 'Підтвердження…' : 'Симулювати підтвердження водія'}</Text></Pressable><Pressable accessibilityLabel="Симулювати невзяття замовлення" onPress={openRejectionSimulation} style={styles.demoRejectButton}><Text style={styles.demoRejectText}>Симулювати невзяття замовлення</Text></Pressable></View> : null}
    </ScrollView>
    <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
      <Pressable accessibilityLabel="Вийти з очікування" onPress={exitToQueue} style={styles.exitButton}>
        <Text style={styles.exitText}>Вийти з очікування</Text>
      </Pressable>
      <Pressable accessibilityLabel="Скасувати призначення" onPress={requestCancel} style={styles.cancelButton}>
        <Text style={styles.cancelText}>Скасувати призначення</Text>
      </Pressable>
    </View>
  </View></SafeAreaView>
  <ConfirmModal
    cancelLabel="Залишити очікування"
    confirmLabel="Скасувати призначення"
    description="Замовлення повернеться в чергу та знову потребуватиме рішення логіста."
    destructive
    onCancel={() => setCancelModalVisible(false)}
    onConfirm={confirmCancel}
    title="Скасувати очікування?"
    visible={cancelModalVisible}
  />
  </>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas }, page: { flex: 1 }, content: { gap: 16, padding: 16 }, header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 42 }, headerButton: { alignItems: 'center', height: 42, justifyContent: 'center', width: 42 }, backButton: { backgroundColor: colors.surface, borderRadius: 13, ...shadows.card }, back: { color: colors.primary, fontSize: 34, lineHeight: 34 }, orderNumber: { color: colors.primary, fontSize: 19, fontWeight: '800' }, waitingCard: { alignItems: 'center', backgroundColor: colors.attentionAccentSoft, borderColor: colors.attentionAccent, borderRadius: 16, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', padding: 16 }, waitingTitle: { color: colors.attentionAccent, fontSize: 15, fontWeight: '800' }, waitingCopy: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', lineHeight: 18, marginTop: 6, maxWidth: 210 }, countdown: { color: colors.attentionAccent, fontSize: 22, fontWeight: '800' }, assignmentCard: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 16, borderWidth: 1, gap: 13, padding: 16, ...shadows.card }, cardTitle: { color: colors.primary, fontSize: 15, fontWeight: '800' }, boardRow: { alignItems: 'center', flexDirection: 'row', gap: 10 }, boardCopy: { flex: 1 }, board: { color: colors.primary, fontSize: 16, fontWeight: '800' }, plate: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 2 }, class: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' }, divider: { backgroundColor: colors.borderSubtle, height: 1 }, driverRow: { alignItems: 'center', flexDirection: 'row', gap: 10 }, driverCopy: { flex: 1 }, meta: { color: colors.textMuted, fontSize: 11, fontWeight: '700' }, driver: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 3 }, pickup: { color: colors.primary, fontSize: 14, fontWeight: '800' }, callButton: { alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: 20, height: 40, justifyContent: 'center', width: 40 }, callButtonDisabled: { backgroundColor: colors.canvas, opacity: 0.7 }, demoCard: { backgroundColor: colors.surface, borderColor: colors.primarySoft, borderRadius: 16, borderWidth: 1, gap: 9, padding: 16, ...shadows.card }, demoTitle: { color: colors.primary, fontSize: 15, fontWeight: '800' }, demoCopy: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 }, demoAcceptButton: { alignItems: 'center', backgroundColor: colors.success, borderRadius: 12, justifyContent: 'center', minHeight: 44, paddingHorizontal: 12 }, demoAcceptText: { color: colors.surface, fontSize: 13, fontWeight: '800', textAlign: 'center' }, demoRejectButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.danger, borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 44, paddingHorizontal: 12 }, demoRejectText: { color: colors.danger, fontSize: 13, fontWeight: '800', textAlign: 'center' }, demoButtonDisabled: { opacity: 0.65 }, footer: { backgroundColor: colors.canvas, borderTopColor: colors.borderSubtle, borderTopWidth: 1, bottom: 0, left: 0, paddingHorizontal: 16, paddingTop: 10, position: 'absolute', right: 0, gap: 8 }, exitButton: { alignItems: 'center', backgroundColor: colors.primary, borderColor: colors.primary, borderRadius: 13, borderWidth: 1, justifyContent: 'center', minHeight: 45 }, exitText: { color: colors.surface, fontSize: 14, fontWeight: '800' }, cancelButton: { alignItems: 'center', backgroundColor: colors.danger, borderColor: colors.danger, borderRadius: 13, borderWidth: 1, justifyContent: 'center', minHeight: 49 }, cancelText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
});
