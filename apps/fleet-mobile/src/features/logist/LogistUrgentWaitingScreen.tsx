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
import { formatUrgentWaitingCountdown, getUrgentWaitingSeconds, isPendingUrgentAssignment } from './logistUrgentWaitingModel';

type MockUrgentAcceptanceBridge = {
  confirmUrgentAssignment?: (orderId: string, driverName: string) => Promise<OrderDetail>;
};

export function LogistUrgentWaitingScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { config, ordersService } = useAppServices();
  const { detailsById, getOrder, timeoutPendingUrgentAssignment, cancelPendingUrgentAssignment } = useOrders();
  const { shifts, users } = useFleet();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [isSimulatingAcceptance, setIsSimulatingAcceptance] = useState(false);
  const timeoutStarted = useRef(false);
  const confirmedNavigationKey = useRef<string | null>(null);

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
    const navigationKey = `${id}:${candidate.version ?? candidate.updatedAt ?? 'confirmed'}`;
    if (confirmedNavigationKey.current === navigationKey) {
      return true;
    }
    confirmedNavigationKey.current = navigationKey;
    router.push(`/(app)/logist/orders/${id}/accepted`);
    return true;
  }, [id]);

  const load = useCallback(async () => {
    if (!id) return returnToOrder();
    try {
      const next = await getOrder(id);
      if (openAccepted(next)) {
        return;
      }
      if (!isPendingUrgentAssignment(next)) return returnToOrder();
      setNow(Date.now());
      setOrder(next);
    } catch {
      returnToOrder();
    }
  }, [getOrder, id, openAccepted, returnToOrder]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    if (liveOrder) {
      openAccepted(liveOrder);
    }
  }, [liveOrder, openAccepted]);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, []);

  const currentDriver = useMemo(() => {
    if (!displayedOrder?.assignedVehicle) return null;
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
    }).then(() => router.replace(`/(app)/logist/orders/${id}/urgent-response`)).catch(async () => {
      timeoutStarted.current = false;
      try {
        const latest = await getOrder(id);
        if (!isPendingUrgentAssignment(latest)) {
          router.replace(`/(app)/logist/orders/${id}/urgent-response`);
        }
      } catch {
        // Keep the waiting screen visible when the refresh also fails.
      }
    });
  }, [deadline, displayedOrder, getOrder, id, now, seconds, timeoutPendingUrgentAssignment]);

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

  const mockAcceptanceService = ordersService as typeof ordersService & MockUrgentAcceptanceBridge;
  const canSimulateAcceptance = config.apiMode === 'mock'
    && typeof mockAcceptanceService.confirmUrgentAssignment === 'function'
    && Boolean(currentDriver);
  const simulateAcceptance = useCallback(async () => {
    if (!id || !currentDriver || !mockAcceptanceService.confirmUrgentAssignment) {
      return;
    }
    setIsSimulatingAcceptance(true);
    try {
      await mockAcceptanceService.confirmUrgentAssignment(id, currentDriver.fullName);
    } finally {
      setIsSimulatingAcceptance(false);
    }
  }, [currentDriver, id, mockAcceptanceService]);

  if (!displayedOrder || !deadline || !displayedOrder.assignedVehicle) return <SafeAreaView style={styles.safeArea} />;
  return <><SafeAreaView edges={['top']} style={styles.safeArea}><View style={styles.page}>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 252 + insets.bottom }]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}><Pressable accessibilityLabel="Назад до роботи" onPress={backToWork} style={[styles.headerButton, styles.backButton]}><Text style={styles.back}>‹</Text></Pressable><Text style={styles.orderNumber}>{displayedOrder.orderNumber}</Text><View style={styles.headerButton} /></View>
      <View accessibilityRole="alert" style={styles.waitingCard}><View><Text style={styles.waitingTitle}>Очікує підтвердження</Text><Text style={styles.waitingCopy}>Водій має підтвердити готовність до {formatTime(deadline)}</Text></View><Text style={styles.countdown}>{formatUrgentWaitingCountdown(seconds)}</Text></View>
      <View style={styles.assignmentCard}><Text style={styles.cardTitle}>Призначено</Text><View style={styles.boardRow}><SymbolView name={{ android: 'directions_car', ios: 'car', web: 'directions_car' }} size={24} tintColor={colors.primary} /><View style={styles.boardCopy}><Text style={styles.board}>{displayedOrder.assignedVehicle.boardNumber}</Text><Text style={styles.plate}>{displayedOrder.assignedVehicle.plateNumber ?? 'Номер не вказано'}</Text></View><Text style={styles.class}>{classLabels[displayedOrder.serviceClass]}</Text></View><View style={styles.divider} /><View style={styles.driverRow}><SymbolView name={{ android: 'person', ios: 'person.crop.circle', web: 'person' }} size={23} tintColor={colors.textMuted} /><View style={styles.driverCopy}><Text style={styles.meta}>Водій</Text><Text style={styles.driver}>{currentDriver?.fullName ?? 'Немає активної зміни'}</Text></View><Pressable accessibilityLabel="Зателефонувати водію" accessibilityState={{ disabled: !currentDriver?.phone }} disabled={!currentDriver?.phone} onPress={callDriver} style={[styles.callButton, !currentDriver?.phone && styles.callButtonDisabled]}><SymbolView name={{ android: 'phone', ios: 'phone', web: 'phone' }} size={19} tintColor={currentDriver?.phone ? colors.primary : colors.textMuted} /></Pressable></View><View style={styles.divider} /><View><Text style={styles.meta}>Подача</Text><Text style={styles.pickup}>{formatDate(displayedOrder.scheduledAt)} · {formatTime(displayedOrder.scheduledAt)}</Text></View></View>
    </ScrollView>
    <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
      {canSimulateAcceptance ? <Pressable accessibilityLabel="Симулювати підтвердження водія" disabled={isSimulatingAcceptance} onPress={() => void simulateAcceptance()} style={[styles.simulateButton, isSimulatingAcceptance && styles.simulateButtonDisabled]}><Text style={styles.simulateText}>{isSimulatingAcceptance ? 'Підтвердження…' : 'Симулювати підтвердження водія'}</Text></Pressable> : null}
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
  safeArea: { flex: 1, backgroundColor: colors.canvas }, page: { flex: 1 }, content: { gap: 16, padding: 16 }, header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 42 }, headerButton: { alignItems: 'center', height: 42, justifyContent: 'center', width: 42 }, backButton: { backgroundColor: colors.surface, borderRadius: 13, ...shadows.card }, back: { color: colors.primary, fontSize: 34, lineHeight: 34 }, orderNumber: { color: colors.primary, fontSize: 19, fontWeight: '800' }, waitingCard: { alignItems: 'center', backgroundColor: colors.attentionAccentSoft, borderColor: colors.attentionAccent, borderRadius: 16, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', padding: 16 }, waitingTitle: { color: colors.attentionAccent, fontSize: 15, fontWeight: '800' }, waitingCopy: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', lineHeight: 18, marginTop: 6, maxWidth: 210 }, countdown: { color: colors.attentionAccent, fontSize: 22, fontWeight: '800' }, assignmentCard: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 16, borderWidth: 1, gap: 13, padding: 16, ...shadows.card }, cardTitle: { color: colors.primary, fontSize: 15, fontWeight: '800' }, boardRow: { alignItems: 'center', flexDirection: 'row', gap: 10 }, boardCopy: { flex: 1 }, board: { color: colors.primary, fontSize: 16, fontWeight: '800' }, plate: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 2 }, class: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' }, divider: { backgroundColor: colors.borderSubtle, height: 1 }, driverRow: { alignItems: 'center', flexDirection: 'row', gap: 10 }, driverCopy: { flex: 1 }, meta: { color: colors.textMuted, fontSize: 11, fontWeight: '700' }, driver: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 3 }, pickup: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 3 }, callButton: { alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: 20, height: 40, justifyContent: 'center', width: 40 }, callButtonDisabled: { backgroundColor: colors.canvas, opacity: 0.7 }, footer: { backgroundColor: colors.canvas, borderTopColor: colors.borderSubtle, borderTopWidth: 1, bottom: 0, left: 0, paddingHorizontal: 16, paddingTop: 10, position: 'absolute', right: 0, gap: 8 }, simulateButton: { alignItems: 'center', backgroundColor: colors.success, borderColor: colors.success, borderRadius: 13, borderWidth: 1, justifyContent: 'center', minHeight: 45 }, simulateButtonDisabled: { opacity: 0.68 }, simulateText: { color: colors.surface, fontSize: 13, fontWeight: '800' }, exitButton: { alignItems: 'center', backgroundColor: colors.primary, borderColor: colors.primary, borderRadius: 13, borderWidth: 1, justifyContent: 'center', minHeight: 45 }, exitText: { color: colors.surface, fontSize: 14, fontWeight: '800' }, cancelButton: { alignItems: 'center', backgroundColor: colors.danger, borderColor: colors.danger, borderRadius: 13, borderWidth: 1, justifyContent: 'center', minHeight: 49 }, cancelText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
});
