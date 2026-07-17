import type { DriverTrip } from '@project-fleet/shared';
import { StyleSheet, Text, View } from 'react-native';

import { driverTripStatusLabel, formatDateTime } from '../driverUtils';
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
          <Text style={styles.label}>Час подачі</Text>
          <Text style={styles.value}>{formatDateTime(trip.scheduledAt)}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.label}>Операція</Text>
          <Text style={styles.value}>{trip.operationName}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.label}>Габарит</Text>
          <Text style={styles.value}>{trip.size === 'xl' ? 'XL' : 'Стандарт'}</Text>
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
        <Text style={styles.commentText}>{trip.dispatcherComment}</Text>
      </View>
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  statusCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 15, backgroundColor: '#E7F2EC', padding: 14 },
  statusLabel: { color: '#5E776B', fontSize: 11, fontWeight: '700' },
  statusValue: { color: '#287154', fontSize: 13, fontWeight: '800' },
  infoCard: { marginTop: 12, borderWidth: 1, borderColor: '#DFE6EC', borderRadius: 16, backgroundColor: '#FFFFFF', padding: 15 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  label: { color: '#80909E', fontSize: 10, fontWeight: '700' },
  value: { flex: 1, color: '#29445B', fontSize: 13, fontWeight: '800', textAlign: 'right' },
  divider: { marginVertical: 13, height: 1, backgroundColor: '#E8EDF2' },
  routeCard: { marginTop: 12, borderRadius: 16, backgroundColor: '#EEF4F8', padding: 15 },
  routeValue: { marginTop: 4, color: '#29445B', fontSize: 14, fontWeight: '700', lineHeight: 20 },
  routeDivider: { marginVertical: 13, height: 1, backgroundColor: '#D8E2EA' },
  customerName: { marginTop: 4, color: '#29445B', fontSize: 14, fontWeight: '800' },
  customerPhone: { marginTop: 3, color: '#557086', fontSize: 13 },
  privacyCard: { marginTop: 12, borderRadius: 14, backgroundColor: '#E9EEF2', padding: 14 },
  privacyText: { color: '#697C8C', fontSize: 12, lineHeight: 18 },
  commentCard: { marginTop: 12, borderRadius: 14, backgroundColor: '#FFF4DF', padding: 14 },
  commentText: { marginTop: 4, color: '#705F3F', fontSize: 13, lineHeight: 19 },
});
