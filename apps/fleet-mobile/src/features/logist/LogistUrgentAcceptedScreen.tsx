import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import { classLabels, formatDate, formatTime } from '@/features/dispatcher/orderPresentation';
import type { OrderDetail } from '@/services/orders/ordersModel';
import { useFleet } from '@/state/FleetProvider';
import { useOrders } from '@/state/OrdersProvider';

import { isConfirmedUrgentAssignment } from './logistUrgentAcceptedModel';
import { isPendingUrgentAssignment } from './logistUrgentWaitingModel';

export function LogistUrgentAcceptedScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { getOrder } = useOrders();
  const { shifts, users } = useFleet();
  const [order, setOrder] = useState<OrderDetail | null>(null);

  const returnToWork = useCallback(() => {
    router.dismissTo('/(app)/logist?tab=work');
  }, []);

  const returnToDetails = useCallback(() => {
    if (id) {
      router.replace(`/(app)/logist/orders/${id}`);
      return;
    }
    router.replace('/(app)/logist');
  }, [id]);

  const load = useCallback(async () => {
    if (!id) {
      returnToDetails();
      return;
    }

    try {
      const next = await getOrder(id);
      if (isConfirmedUrgentAssignment(next)) {
        setOrder(next);
        return;
      }
      if (isPendingUrgentAssignment(next)) {
        router.replace(`/(app)/logist/orders/${id}/waiting`);
        return;
      }
      returnToDetails();
    } catch {
      router.replace('/(app)/logist');
    }
  }, [getOrder, id, returnToDetails]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const currentDriver = useMemo(() => {
    if (!order?.assignedVehicle) {
      return null;
    }
    const shift = shifts.find(
      (item) => item.vehicleId === order.assignedVehicle?.id && item.status === 'active',
    );
    return shift ? users.find((user) => user.id === shift.driverId) ?? null : null;
  }, [order, shifts, users]);

  const callDriver = useCallback(() => {
    const phone = currentDriver?.phone;
    if (phone) {
      void Linking.openURL(`tel:${phone.replace(/\s/g, '')}`);
    }
  }, [currentDriver?.phone]);

  if (!order || !order.assignedVehicle) {
    return <SafeAreaView style={styles.safeArea} />;
  }

  const confirmedAt = order.updatedAt ?? order.scheduledAt;

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.page}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: 126 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityLabel="Назад до замовлень у роботі"
              accessibilityRole="button"
              hitSlop={8}
              onPress={returnToWork}
              style={[styles.headerButton, styles.backButton]}
            >
              <Text style={styles.back}>‹</Text>
            </Pressable>
            <Text style={styles.orderNumber}>{order.orderNumber}</Text>
            <View style={styles.headerButton} />
          </View>

          <View accessibilityRole="alert" style={styles.confirmedCard}>
            <View style={styles.checkmark}>
              <SymbolView
                name={{ android: 'check', ios: 'checkmark', web: 'check' }}
                size={30}
                tintColor={colors.successStrong}
              />
            </View>
            <View style={styles.confirmedCopy}>
              <Text style={styles.confirmedTitle}>Підтверджено водієм</Text>
              <Text style={styles.confirmedText}>
                Водій підтвердив готовність до виконання замовлення
              </Text>
              <Text style={styles.confirmedAt}>
                {formatDate(confirmedAt)} · {formatTime(confirmedAt)}
              </Text>
            </View>
          </View>

          <View style={styles.assignmentCard}>
            <Text style={styles.cardTitle}>Призначено</Text>
            <View style={styles.boardRow}>
              <SymbolView
                name={{ android: 'directions_car', ios: 'car', web: 'directions_car' }}
                size={24}
                tintColor={colors.primary}
              />
              <View style={styles.boardCopy}>
                <Text style={styles.board}>{order.assignedVehicle.boardNumber}</Text>
                <Text style={styles.plate}>
                  {order.assignedVehicle.plateNumber ?? 'Номер не вказано'}
                </Text>
              </View>
              <Text style={styles.class}>{classLabels[order.serviceClass]}</Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.driverRow}>
              <SymbolView
                name={{ android: 'person', ios: 'person.crop.circle', web: 'person' }}
                size={23}
                tintColor={colors.textMuted}
              />
              <View style={styles.driverCopy}>
                <Text style={styles.meta}>Водій</Text>
                <Text style={styles.driver}>
                  {currentDriver?.fullName ?? 'Немає активної зміни'}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Зателефонувати водію"
                accessibilityState={{ disabled: !currentDriver?.phone }}
                disabled={!currentDriver?.phone}
                onPress={callDriver}
                style={[styles.callButton, !currentDriver?.phone && styles.callButtonDisabled]}
              >
                <SymbolView
                  name={{ android: 'phone', ios: 'phone', web: 'phone' }}
                  size={19}
                  tintColor={currentDriver?.phone ? colors.primary : colors.textMuted}
                />
              </Pressable>
            </View>

            <View style={styles.divider} />

            <View>
              <Text style={styles.meta}>Подача</Text>
              <Text style={styles.pickup}>
                {formatDate(order.scheduledAt)} · {formatTime(order.scheduledAt)}
              </Text>
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
          <Pressable
            accessibilityLabel="До замовлень у роботі"
            onPress={returnToWork}
            style={styles.footerButton}
          >
            <Text style={styles.footerButtonText}>До замовлень у роботі</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  page: { flex: 1 },
  content: { gap: 16, padding: 16 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 42,
  },
  headerButton: { alignItems: 'center', height: 42, justifyContent: 'center', width: 42 },
  backButton: { backgroundColor: colors.surface, borderRadius: 13, ...shadows.card },
  back: { color: colors.primary, fontSize: 34, lineHeight: 34 },
  orderNumber: { color: colors.primary, fontSize: 19, fontWeight: '800' },
  confirmedCard: {
    alignItems: 'center',
    backgroundColor: colors.successSoft,
    borderColor: colors.success,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 13,
    padding: 16,
  },
  checkmark: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.successStrong,
    borderRadius: 27,
    borderWidth: 2,
    height: 54,
    justifyContent: 'center',
    width: 54,
  },
  confirmedCopy: { flex: 1 },
  confirmedTitle: { color: colors.successStrong, fontSize: 16, fontWeight: '800' },
  confirmedText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', lineHeight: 18, marginTop: 5 },
  confirmedAt: { color: colors.successStrong, fontSize: 12, fontWeight: '800', marginTop: 5 },
  assignmentCard: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 16, borderWidth: 1, gap: 13, padding: 16, ...shadows.card },
  cardTitle: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  boardRow: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  boardCopy: { flex: 1 },
  board: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  plate: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 2 },
  class: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
  divider: { backgroundColor: colors.borderSubtle, height: 1 },
  driverRow: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  driverCopy: { flex: 1 },
  meta: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  driver: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 3 },
  pickup: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 3 },
  callButton: { alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: 20, height: 40, justifyContent: 'center', width: 40 },
  callButtonDisabled: { backgroundColor: colors.canvas, opacity: 0.7 },
  footer: { backgroundColor: colors.canvas, borderTopColor: colors.borderSubtle, borderTopWidth: 1, bottom: 0, left: 0, paddingHorizontal: 16, paddingTop: 10, position: 'absolute', right: 0 },
  footerButton: { alignItems: 'center', backgroundColor: colors.primary, borderColor: colors.primary, borderRadius: 13, borderWidth: 1, justifyContent: 'center', minHeight: 49 },
  footerButtonText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
});
