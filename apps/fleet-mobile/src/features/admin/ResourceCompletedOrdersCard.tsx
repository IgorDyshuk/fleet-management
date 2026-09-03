import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';
import type { CompletedResourceOrder } from '@/services/resources/resourceOrderHistoryService';

import type { ResourceOrderHistoryStatus } from './useResourceOrderHistory';

const formatCompletedAt = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return `${String(date.getDate()).padStart(2, '0')}.${String(
    date.getMonth() + 1,
  ).padStart(2, '0')}.${date.getFullYear()}, ${String(date.getHours()).padStart(
    2,
    '0',
  )}:${String(date.getMinutes()).padStart(2, '0')}`;
};

export function ResourceCompletedOrdersCard({
  items,
  resourceType,
  status,
}: {
  items: readonly CompletedResourceOrder[];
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
        <View key={item.id} style={[styles.row, index > 0 && styles.divider]}>
          <View style={styles.topRow}>
            <Text style={styles.orderNumber}>{item.orderNumber}</Text>
            <Text style={styles.completedAt}>{formatCompletedAt(item.completedAt)}</Text>
          </View>
          <Text numberOfLines={1} style={styles.customerName}>
            {item.customerName ?? 'Клієнт не вказаний'}
          </Text>
          <Text numberOfLines={1} style={styles.route}>{item.pickupAddress}</Text>
          <Text numberOfLines={1} style={styles.route}>→ {item.destinationAddress}</Text>
          <Text numberOfLines={1} style={styles.resource}>
            {resourceType === 'vehicle'
              ? `Водій: ${item.driver.name}`
              : `Борт: ${item.vehicle.registrationNumber} · ${item.vehicle.name}`}
          </Text>
        </View>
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
  completedAt: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  customerName: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 7 },
  divider: { borderTopColor: colors.border, borderTopWidth: 1 },
  orderNumber: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  resource: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', marginTop: 9 },
  route: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', lineHeight: 18, marginTop: 3 },
  row: { paddingHorizontal: 16, paddingVertical: 15 },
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
  topRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
});
