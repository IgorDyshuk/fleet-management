import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useCallback, useState } from 'react';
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
import {
  classLabels,
  formatDate,
  formatMoney,
  formatTime,
  operationLabels,
  priorityLabels,
} from '@/features/dispatcher/orderPresentation';
import { getOrderCurrentDriver, type OrderDetail } from '@/services/orders/ordersModel';
import { useOrders } from '@/state/OrdersProvider';

import { getOrderDetailHref } from '@/features/workspaceBackNavigation';

import { clearLogistAssignmentDraft } from './logistAssignmentConditionsModel';
import { isConfirmedUrgentAssignment } from './logistUrgentAcceptedModel';
import { isPendingUrgentAssignment } from './logistUrgentWaitingModel';

type ScreenState =
  | { order: null; status: 'loading' }
  | { order: OrderDetail; status: 'success' };

export function LogistUrgentAcceptedScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { getOrder } = useOrders();
  const [state, setState] = useState<ScreenState>({ order: null, status: 'loading' });

  const returnToQueue = useCallback(() => {
    router.dismissTo('/(app)/logist');
  }, []);

  const returnToDetails = useCallback(() => {
    if (id) {
      router.replace(`/(app)/logist/orders/${id}`);
      return;
    }
    router.replace('/(app)/logist');
  }, [id]);

  const returnToAssignedOrder = useCallback(() => {
    if (id) {
      router.replace(getOrderDetailHref('logist', id, 'queue'));
      return;
    }
    router.replace('/(app)/logist?tab=work');
  }, [id]);

  const load = useCallback(async () => {
    if (!id) {
      router.replace('/(app)/logist');
      return;
    }

    try {
      const order = await getOrder(id);
      if (isConfirmedUrgentAssignment(order)) {
        clearLogistAssignmentDraft(id);
        setState({ order, status: 'success' });
        return;
      }
      if (isPendingUrgentAssignment(order)) {
        router.replace(`/(app)/logist/orders/${id}/waiting`);
        return;
      }
      returnToDetails();
    } catch {
      router.replace(`/(app)/logist/orders/${id}`);
    }
  }, [getOrder, id, returnToDetails]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const order = state.status === 'success' ? state.order : null;
  const driver = order ? getOrderCurrentDriver(order) : null;

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.page}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: 146 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
        >
          {!order ? <LoadingCard /> : (
            <>
              <View style={styles.hero}>
                <View style={styles.checkmark}>
                  <SymbolView
                    name={{ android: 'check', ios: 'checkmark', web: 'check' }}
                    size={38}
                    tintColor={colors.successStrong}
                  />
                </View>
                <Text style={styles.title}>Борт призначено</Text>
                <Text style={styles.subtitle}>
                  Водій підтвердив готовність до виконання замовлення.
                </Text>
              </View>

              <InfoCard
                accessibilityLabel={`Підтверджене призначення ${order.orderNumber}`}
                title="Підсумок замовлення"
              >
                <View style={styles.orderRow}>
                  <Text style={styles.orderNumber}>{order.orderNumber}</Text>
                  <View style={styles.confirmedBadge}>
                    <Text style={styles.confirmedBadgeText}>Підтверджено</Text>
                  </View>
                </View>
                <View style={styles.divider} />
                <MetaRow
                  leftLabel="Пріоритет"
                  leftValue={priorityLabels[order.priority]}
                  rightLabel="Клас"
                  rightValue={classLabels[order.serviceClass]}
                  urgent={order.priority === 'urgent'}
                />
                <InfoRow
                  icon={{ android: 'calendar_today', ios: 'calendar', web: 'calendar_today' }}
                  label="Дата та інтервал"
                  value={`${formatDate(order.scheduledAt)} · ${formatTime(order.scheduledAt)} — ${formatOptionalTime(order.scheduledEndAt)}`}
                />
                <View style={styles.locationsRow}>
                  <RouteRow color={colors.successDot} label="Подача" value={order.pickupAddress} />
                  <RouteRow
                    alignRight
                    color={colors.routeDestination}
                    label="Призначення"
                    value={order.destinationAddress}
                  />
                </View>
                <View style={styles.divider} />
                <InfoRow
                  icon={{ android: 'sell', ios: 'tag', web: 'sell' }}
                  label="Операція"
                  value={operationLabels[order.operationType]}
                />
                <InfoRow
                  icon={{ android: 'directions_car', ios: 'car', web: 'directions_car' }}
                  label="Призначений борт"
                  last={!driver}
                  value={`${order.assignedVehicle?.boardNumber ?? '—'} · ${order.assignedVehicle?.plateNumber ?? 'без номера'}`}
                />
                {driver ? (
                  <View style={styles.infoRow}>
                    <SymbolView
                      name={{ android: 'person', ios: 'person.crop.circle', web: 'person' }}
                      size={17}
                      tintColor={colors.textMuted}
                    />
                    <Text style={styles.resultLabel}>Поточний водій</Text>
                    <Text style={styles.resultValue}>{driver.name}</Text>
                  </View>
                ) : null}
                <FinancialRow
                  clientPrice={formatMoney(order.clientPriceMinor)}
                  executorPayment={formatMoney(order.assignment?.plannedExecutorPaymentMinor)}
                />
              </InfoCard>
            </>
          )}
        </ScrollView>

        {order ? (
          <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
            <Pressable
              accessibilityLabel="Відкрити замовлення"
              accessibilityRole="button"
              onPress={returnToAssignedOrder}
              style={styles.primaryButton}
            >
              <Text style={styles.primaryButtonText}>До замовлення</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Повернутися до черги"
              accessibilityRole="button"
              onPress={returnToQueue}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>До черги</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function InfoCard({ accessibilityLabel, children, title }: { accessibilityLabel?: string; children: React.ReactNode; title: string }) {
  return <View accessibilityLabel={accessibilityLabel} style={styles.infoCard}><Text style={styles.cardTitle}>{title}</Text>{children}</View>;
}

function InfoRow({ icon, label, last, value }: { icon: SymbolViewProps['name']; label: string; last?: boolean; value: string }) {
  return <View style={[styles.infoRow, !last && styles.rowBorder]}><SymbolView name={icon} size={17} tintColor={colors.textMuted} /><Text style={styles.resultLabel}>{label}</Text><Text style={styles.resultValue}>{value}</Text></View>;
}

function MetaRow({ leftLabel, leftValue, rightLabel, rightValue, urgent }: { leftLabel: string; leftValue: string; rightLabel: string; rightValue: string; urgent?: boolean }) {
  return <View style={styles.metaRow}><View style={styles.metaColumn}><Text style={styles.metaLabel}>{leftLabel}</Text><Text style={[styles.metaValue, urgent && styles.urgentValue]}>{leftValue}</Text></View><View style={[styles.metaColumn, styles.metaColumnRight]}><Text style={[styles.metaLabel, styles.textRight]}>{rightLabel}</Text><Text style={[styles.metaValue, styles.textRight]}>{rightValue}</Text></View></View>;
}

function FinancialRow({ clientPrice, executorPayment }: { clientPrice: string; executorPayment: string }) {
  return <View style={styles.financialRow}><View style={styles.financialColumn}><Text style={styles.metaLabel}>Ціна для клієнта</Text><Text style={styles.financialValue}>{clientPrice}</Text></View><View style={[styles.financialColumn, styles.financialColumnRight]}><Text style={[styles.metaLabel, styles.textRight]}>Планова виплата виконавцю</Text><Text style={[styles.financialValue, styles.textRight]}>{executorPayment}</Text></View></View>;
}

function RouteRow({ alignRight, color, label, value }: { alignRight?: boolean; color: string; label: string; value: string }) {
  if (alignRight) {
    return <View style={[styles.routeRow, styles.routeRowRight]}><View style={[styles.routeCopy, styles.routeCopyRight]}><View style={styles.routeHeadingRight}><View style={[styles.routeDot, styles.routeDotInline, { backgroundColor: color }]} /><Text style={[styles.routeLabel, styles.routeLabelRight]}>{label}</Text></View><Text style={[styles.routeValue, styles.routeValueRight]}>{value}</Text></View></View>;
  }
  return <View style={styles.routeRow}><View style={[styles.routeDot, { backgroundColor: color }]} /><View style={styles.routeCopy}><Text style={styles.routeLabel}>{label}</Text><Text style={styles.routeValue}>{value}</Text></View></View>;
}

function LoadingCard() {
  return <View style={styles.loadingCard}><ActivityIndicator color={colors.primary} /><Text style={styles.loadingText}>Перевіряємо підтвердження водія…</Text></View>;
}

const formatOptionalTime = (value: string | null | undefined) => value ? formatTime(value) : '—';

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  page: { flex: 1 },
  content: { gap: 10, padding: 16 },
  hero: { alignItems: 'center', paddingHorizontal: 12 },
  checkmark: { alignItems: 'center', backgroundColor: colors.successSoft, borderColor: colors.successStrong, borderRadius: 38, borderWidth: 2, height: 76, justifyContent: 'center', width: 76 },
  title: { color: colors.primary, fontSize: 24, fontWeight: '800', marginTop: 14, textAlign: 'center' },
  subtitle: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', lineHeight: 19, marginTop: 6, textAlign: 'center' },
  infoCard: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 18, borderWidth: 1, gap: 9, padding: 16, ...shadows.card },
  cardTitle: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  orderRow: { alignItems: 'center', flexDirection: 'row', gap: 10, justifyContent: 'space-between' },
  orderNumber: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  confirmedBadge: { backgroundColor: colors.successSoft, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 5 },
  confirmedBadgeText: { color: colors.successStrong, fontSize: 11, fontWeight: '800' },
  divider: { backgroundColor: colors.borderSubtle, height: 1 },
  infoRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 9, minHeight: 33, paddingVertical: 2 },
  rowBorder: { borderBottomColor: colors.borderSubtle, borderBottomWidth: 1, paddingBottom: 9 },
  resultLabel: { color: colors.textMuted, flexShrink: 0, fontSize: 12, fontWeight: '700', marginTop: 3 },
  resultValue: { color: colors.primary, flex: 1, fontSize: 13, fontWeight: '800', lineHeight: 19, minWidth: 0, textAlign: 'right' },
  metaRow: { alignItems: 'flex-start', borderBottomColor: colors.borderSubtle, borderBottomWidth: 1, flexDirection: 'row', gap: 12, paddingBottom: 9 },
  metaColumn: { flex: 1, gap: 2 },
  metaColumnRight: { alignItems: 'flex-end' },
  metaLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  metaValue: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  urgentValue: { color: colors.attentionAccent },
  textRight: { textAlign: 'right' },
  financialRow: { alignItems: 'flex-start', borderTopColor: colors.borderSubtle, borderTopWidth: 1, flexDirection: 'row', gap: 12, paddingTop: 10 },
  financialColumn: { flex: 1, gap: 2 },
  financialColumnRight: { alignItems: 'flex-end' },
  financialValue: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  locationsRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 16, paddingVertical: 2 },
  routeRow: { alignItems: 'flex-start', flex: 1, flexDirection: 'row', gap: 8, minWidth: 0 },
  routeRowRight: { justifyContent: 'flex-end' },
  routeDot: { borderRadius: 6, height: 12, marginTop: 4, width: 12 },
  routeDotInline: { marginTop: 0 },
  routeCopy: { flex: 1, gap: 3 },
  routeCopyRight: { alignItems: 'flex-end' },
  routeHeadingRight: { alignItems: 'center', flexDirection: 'row', gap: 7 },
  routeLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  routeLabelRight: { textAlign: 'right' },
  routeValue: { color: colors.primary, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  routeValueRight: { textAlign: 'right' },
  footer: { backgroundColor: colors.canvas, borderTopColor: colors.borderSubtle, borderTopWidth: 1, bottom: 0, gap: 8, left: 0, paddingHorizontal: 16, paddingTop: 10, position: 'absolute', right: 0, ...shadows.floating },
  primaryButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 13, justifyContent: 'center', minHeight: 49, paddingHorizontal: 14 },
  primaryButtonText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  secondaryButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 42 },
  secondaryButtonText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  loadingCard: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 16, gap: 12, padding: 28, ...shadows.card },
  loadingText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
});
