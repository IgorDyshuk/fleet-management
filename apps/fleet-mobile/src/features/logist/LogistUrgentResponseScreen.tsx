import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import { ConfirmModal } from '@/features/driver/components/ConfirmModal';
import type { OrderDetail } from '@/services/orders/ordersModel';
import { useOrders } from '@/state/OrdersProvider';

import {
  getLatestUrgentResponseReason,
  isUrgentResponseOrder,
} from './logistUrgentResponseModel';
import { isConfirmedUrgentAssignment } from './logistUrgentAcceptedModel';
import { isPendingUrgentAssignment } from './logistUrgentWaitingModel';

type ScreenState = { order: OrderDetail | null; status: 'loading' | 'success' };

export function LogistUrgentResponseScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const insets = useSafeAreaInsets();
  const { detailsById, getOrder } = useOrders();
  const [state, setState] = useState<ScreenState>({ order: null, status: 'loading' });
  const [continueModalVisible, setContinueModalVisible] = useState(false);

  const liveOrder = id ? detailsById[id] : undefined;
  const order = liveOrder ?? (state.status === 'success' ? state.order : null);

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
  }, [getOrder, id, openDetails, returnToQueue]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const responseReason = order ? getLatestUrgentResponseReason(order) : null;
  const responseTitle = responseReason?.code === 'driver_confirmation_timeout'
    ? 'Час очікування вичерпано'
    : responseReason?.code === 'resource_unavailable'
      ? 'Проблема з бортом'
      : 'Водій не підтвердив замовлення';
  const actualSummary = responseReason?.summary ?? 'Водій не підтвердив готовність до виконання замовлення.';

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

          <View style={styles.nextCard}>
            <Text style={styles.cardTitle}>Що далі?</Text>
            <Text style={styles.nextText}>Замовлення повернено в чергу для нового призначення.</Text>
            <Text style={styles.nextText}>Ви можете перевірити умови та призначити інший борт.</Text>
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
      title="Як продовжити?"
      visible={continueModalVisible}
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
  nextCard: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 16, borderWidth: 1, gap: 10, padding: 18, ...shadows.card },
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
