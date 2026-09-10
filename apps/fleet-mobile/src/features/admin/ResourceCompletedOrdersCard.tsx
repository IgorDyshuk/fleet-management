import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';
import type { CompletedResourceOrder } from '@/services/resources/resourceOrderHistoryService';

import type { ResourceOrderHistoryStatus } from './useResourceOrderHistory';

const formatCompletedAt = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return `${String(date.getDate()).padStart(2, '0')}.${String(
    date.getMonth() + 1,
  ).padStart(2, '0')} · ${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
};

export function ResourceCompletedOrdersCard({
  items,
  onOpenOrder,
  resourceType,
  status,
}: {
  items: readonly CompletedResourceOrder[];
  onOpenOrder(orderId: string): void;
  resourceType: 'driver' | 'vehicle';
  status: ResourceOrderHistoryStatus;
}) {
  if (status === 'loading') {
    return <View style={styles.stateCard}><ActivityIndicator color={colors.primary} /></View>;
  }

  if (status === 'unavailable') {
    return (
      <View style={styles.stateCard}>
        <Text style={styles.stateTitle}>Історію підключимо після оновлення сервера</Text>
      </View>
    );
  }

  if (status === 'error') {
    return (
      <View style={styles.stateCard}>
        <Text style={styles.stateTitle}>Не вдалося завантажити історію замовлень</Text>
      </View>
    );
  }

  if (items.length === 0) {
    return (
      <View style={styles.stateCard}>
        <Text style={styles.stateTitle}>Виконаних замовлень ще немає</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      {items.map((item, index) => (
        <Pressable
          accessibilityLabel={`Відкрити замовлення ${item.orderNumber}`}
          accessibilityRole="button"
          key={item.id}
          onPress={() => onOpenOrder(item.id)}
          style={({ pressed }) => [
            styles.row,
            index > 0 && styles.divider,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.topRow}>
            <Text style={styles.orderNumber}>{item.orderNumber}</Text>
            <View style={styles.topRowEnd}>
              <Text style={styles.completedAt}>{formatCompletedAt(item.completedAt)}</Text>
              <SymbolView
                fallback={<Text style={styles.chevronFallback}>›</Text>}
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                size={16}
                tintColor={colors.primary}
              />
            </View>
          </View>
          <Text numberOfLines={1} style={styles.customerName}>
            {item.customerName ?? 'Клієнт не вказаний'}
          </Text>
          <Text numberOfLines={1} style={styles.route}>
            {item.pickupAddress} <Text style={styles.routeArrow}>→</Text> {item.destinationAddress}
          </Text>
          <Text numberOfLines={1} style={styles.resource}>
            {resourceType === 'vehicle'
              ? `Водій: ${item.driver.name}`
              : `Борт: ${item.vehicle.registrationNumber} · ${item.vehicle.name}`}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  completedAt: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  chevronFallback: { color: colors.primary, fontSize: 22, fontWeight: '700', lineHeight: 22 },
  customerName: { color: colors.text, fontSize: 15, fontWeight: '800', lineHeight: 19, marginTop: 6 },
  divider: { borderTopColor: colors.border, borderTopWidth: 1 },
  orderNumber: { color: colors.primary, flexShrink: 1, fontSize: 15, fontWeight: '800', lineHeight: 20 },
  resource: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', marginTop: 7 },
  route: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', lineHeight: 16, marginTop: 3 },
  routeArrow: { color: colors.textSecondary, fontWeight: '800' },
  pressed: { backgroundColor: colors.primarySoft },
  row: { paddingHorizontal: 16, paddingVertical: 16 },
  stateCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    minHeight: 68,
    justifyContent: 'center',
    padding: 16,
  },
  stateTitle: { color: colors.textSecondary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  topRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  topRowEnd: { alignItems: 'center', flexDirection: 'row', flexShrink: 0, gap: 6, marginLeft: 'auto' },
});
