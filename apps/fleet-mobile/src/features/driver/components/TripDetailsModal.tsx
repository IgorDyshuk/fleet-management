import type { DriverTrip } from '@project-fleet/shared';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

import { driverTripStatusLabel, formatDateTime, getDispatcherCommentLabel } from '../driverUtils';
import { DriverModal } from './DriverModal';

interface TripDetailsModalProps {
  trip: DriverTrip | null;
  onClose(): void;
}

export function TripDetailsModal({ trip, onClose }: TripDetailsModalProps) {
  if (!trip) {
    return null;
  }

  const hidesPersonalData = trip.status === 'completed';

  return (
    <DriverModal
      eyebrow={trip.priority === 'urgent' ? 'ТЕРМІНОВИЙ РЕЙС' : 'ПЛАНОВИЙ РЕЙС'}
      onClose={onClose}
      title={trip.orderNumber}
      visible
    >
      <View style={styles.statusCard}>
        <Text style={styles.statusLabel}>Статус</Text>
        <Text style={styles.statusValue}>{driverTripStatusLabel[trip.status]}</Text>
      </View>

      <View style={styles.infoCard}>
        <View style={styles.infoRow}>
          <Text style={styles.label}>Час виконання</Text>
          <Text style={styles.value}>
            {formatDateTime(trip.scheduledAt)}
            {trip.scheduledEndAt ? ` — ${formatDateTime(trip.scheduledEndAt)}` : ''}
          </Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.label}>Операція</Text>
          <Text style={styles.value}>{trip.operationName}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.label}>Статус</Text>
          <Text style={styles.value}>{trip.serviceClass === 'vip' ? 'VIP' : 'Стандарт'}</Text>
        </View>
      </View>

      <View style={styles.routeCard}>
        <Text style={styles.label}>Подача</Text>
        <Text style={styles.routeValue}>{trip.pickupAddress}</Text>
        <View style={styles.routeDivider} />
        <Text style={styles.label}>Доставка</Text>
        <Text style={styles.routeValue}>{trip.destinationAddress}</Text>
      </View>

      {!hidesPersonalData ? (
        <View style={styles.infoCard}>
          <Text style={styles.label}>Замовник</Text>
          <Text style={styles.customerName}>{trip.customerName}</Text>
          <Text style={styles.customerPhone}>{trip.customerPhone}</Text>
        </View>
      ) : (
        <View style={styles.privacyCard}>
          <Text style={styles.privacyText}>
            Контактні дані приховано після завершення рейсу.
          </Text>
        </View>
      )}

      <View style={styles.commentCard}>
        <Text style={styles.label}>Коментар диспетчера</Text>
        <Text style={styles.commentText}>{getDispatcherCommentLabel(trip.dispatcherComment)}</Text>
      </View>
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  statusCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 15, backgroundColor: colors.successSoft, padding: 14 },
  statusLabel: { color: colors.successStrong, fontSize: 11, fontWeight: '700' },
  statusValue: { color: colors.success, fontSize: 13, fontWeight: '800' },
  infoCard: { marginTop: 12, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 16, backgroundColor: colors.surface, padding: 15 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  label: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  value: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '800', textAlign: 'right' },
  divider: { marginVertical: 13, height: 1, backgroundColor: colors.divider },
  routeCard: { marginTop: 12, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 16, backgroundColor: colors.primarySofter, padding: 15 },
  routeValue: { marginTop: 4, color: colors.text, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  routeDivider: { marginVertical: 13, height: 1, backgroundColor: colors.border },
  customerName: { marginTop: 4, color: colors.text, fontSize: 14, fontWeight: '800' },
  customerPhone: { marginTop: 3, color: colors.textSecondary, fontSize: 13 },
  privacyCard: { marginTop: 12, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 14, backgroundColor: colors.surface, padding: 14 },
  privacyText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  commentCard: { marginTop: 12, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 14, backgroundColor: colors.warningSoft, padding: 14 },
  commentText: { marginTop: 4, color: colors.warning, fontSize: 13, lineHeight: 19 },
});
