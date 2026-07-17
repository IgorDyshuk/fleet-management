import type { DriverTrip } from '@project-fleet/shared';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';

import {
  driverTripStatusLabel,
  formatDateTime,
  getNavigationAddress,
  getNavigationLabel,
  getTripProgress,
  tripActionCopy,
} from '../driverUtils';

interface TripCardProps {
  trip: DriverTrip;
  loading: boolean;
  onRequestAdvance(trip: DriverTrip): void;
  onRequestBreakdown(): void;
}

export function TripCard({
  trip,
  loading,
  onRequestAdvance,
  onRequestBreakdown,
}: TripCardProps) {
  const progress = getTripProgress(trip.status);
  const action = tripActionCopy[trip.status];
  const navigationAddress = getNavigationAddress(trip);

  const openNavigation = () => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
      navigationAddress,
    )}`;
    void Linking.openURL(url);
  };

  const callCustomer = () => {
    void Linking.openURL(`tel:${trip.customerPhone.replace(/\s/g, '')}`);
  };

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.priorityBlock}>
          <View
            style={[
              styles.priorityPill,
              trip.priority === 'urgent' && styles.priorityPillUrgent,
            ]}
          >
            <Text
              style={[
                styles.priorityText,
                trip.priority === 'urgent' && styles.priorityTextUrgent,
              ]}
            >
              {trip.priority === 'urgent' ? 'ТЕРМІНОВИЙ' : 'ПЛАНОВИЙ'}
            </Text>
          </View>
          <Text style={styles.orderNumber}>{trip.orderNumber}</Text>
        </View>
        <View style={styles.statusPill}>
          <Text style={styles.statusText}>{driverTripStatusLabel[trip.status]}</Text>
        </View>
      </View>

      <View style={styles.progressRow}>
        {[1, 2, 3, 4].map((step) => (
          <View
            key={step}
            style={[styles.progressSegment, step <= progress && styles.progressSegmentActive]}
          />
        ))}
      </View>

      <View style={styles.timeRow}>
        <Text style={styles.timeLabel}>Час подачі</Text>
        <Text style={styles.timeValue}>{formatDateTime(trip.scheduledAt)}</Text>
      </View>

      <View style={styles.routeCard}>
        <View style={styles.routeRow}>
          <View style={styles.pickupDot} />
          <View style={styles.routeCopy}>
            <Text style={styles.metaLabel}>Подача</Text>
            <Text style={styles.routeValue}>{trip.pickupAddress}</Text>
          </View>
        </View>
        <View style={styles.routeLine} />
        <View style={styles.routeRow}>
          <View style={styles.destinationDot} />
          <View style={styles.routeCopy}>
            <Text style={styles.metaLabel}>Доставка</Text>
            <Text style={styles.routeValue}>{trip.destinationAddress}</Text>
          </View>
        </View>
      </View>

      <View style={styles.detailsGrid}>
        <View style={styles.detailItem}>
          <Text style={styles.metaLabel}>Операція</Text>
          <Text style={styles.detailValue}>{trip.operationName}</Text>
        </View>
        <View style={styles.detailItem}>
          <Text style={styles.metaLabel}>Габарит</Text>
          <Text style={styles.detailValue}>{trip.size === 'xl' ? 'XL' : 'Стандарт'}</Text>
        </View>
      </View>

      <View style={styles.customerCard}>
        <View style={styles.customerCopy}>
          <Text style={styles.metaLabel}>Замовник</Text>
          <Text style={styles.customerName}>{trip.customerName}</Text>
          <Text style={styles.customerPhone}>{trip.customerPhone}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={callCustomer} style={styles.callButton}>
          <Text style={styles.callText}>Подзвонити</Text>
        </Pressable>
      </View>

      <View style={styles.commentCard}>
        <Text style={styles.metaLabel}>Коментар диспетчера</Text>
        <Text style={styles.commentText}>{trip.dispatcherComment}</Text>
      </View>

      <View style={styles.actions}>
        <ActionButton onPress={openNavigation} variant="secondary">
          {getNavigationLabel(trip)}
        </ActionButton>
        {action ? (
          <ActionButton loading={loading} onPress={() => onRequestAdvance(trip)}>
            {action.label}
          </ActionButton>
        ) : null}
        <ActionButton disabled={loading} onPress={onRequestBreakdown} variant="danger">
          Повідомити про поломку
        </ActionButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, backgroundColor: '#FFFFFF', padding: 18 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  priorityBlock: { flex: 1, alignItems: 'flex-start' },
  priorityPill: { borderRadius: 99, backgroundColor: '#E7EEF4', paddingHorizontal: 9, paddingVertical: 5 },
  priorityPillUrgent: { backgroundColor: '#FCE6E3' },
  priorityText: { color: '#496A84', fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  priorityTextUrgent: { color: '#A03B34' },
  orderNumber: { marginTop: 8, color: '#152C40', fontSize: 26, fontWeight: '800' },
  statusPill: { maxWidth: 130, borderRadius: 12, backgroundColor: '#E4F1EA', paddingHorizontal: 9, paddingVertical: 7 },
  statusText: { color: '#2B7659', fontSize: 10, fontWeight: '800', textAlign: 'center' },
  progressRow: { marginTop: 16, flexDirection: 'row', gap: 5 },
  progressSegment: { flex: 1, height: 5, borderRadius: 99, backgroundColor: '#E2E8ED' },
  progressSegmentActive: { backgroundColor: '#2F6F9F' },
  timeRow: { marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  timeLabel: { color: '#708394', fontSize: 12, fontWeight: '700' },
  timeValue: { color: '#203A50', fontSize: 14, fontWeight: '800' },
  routeCard: { marginTop: 14, borderRadius: 17, backgroundColor: '#F3F7FA', padding: 15 },
  routeRow: { flexDirection: 'row', gap: 12 },
  routeCopy: { flex: 1 },
  routeLine: { width: 2, height: 24, marginLeft: 4, marginVertical: 3, backgroundColor: '#CDD9E2' },
  pickupDot: { width: 11, height: 11, marginTop: 3, borderRadius: 99, backgroundColor: '#2F6F9F' },
  destinationDot: { width: 11, height: 11, marginTop: 3, borderRadius: 3, backgroundColor: '#D36843' },
  metaLabel: { color: '#80909E', fontSize: 10, fontWeight: '700' },
  routeValue: { marginTop: 3, color: '#20394E', fontSize: 14, fontWeight: '700', lineHeight: 20 },
  detailsGrid: { marginTop: 12, flexDirection: 'row', gap: 9 },
  detailItem: { flex: 1, borderWidth: 1, borderColor: '#E2E8ED', borderRadius: 14, padding: 12 },
  detailValue: { marginTop: 4, color: '#29445B', fontSize: 13, fontWeight: '800' },
  customerCard: { marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderWidth: 1, borderColor: '#E2E8ED', borderRadius: 15, padding: 13 },
  customerCopy: { flex: 1 },
  customerName: { marginTop: 4, color: '#223C52', fontSize: 14, fontWeight: '800' },
  customerPhone: { marginTop: 3, color: '#537087', fontSize: 13 },
  callButton: { borderRadius: 11, backgroundColor: '#E3EEF6', paddingHorizontal: 11, paddingVertical: 10 },
  callText: { color: '#2F638A', fontSize: 11, fontWeight: '800' },
  commentCard: { marginTop: 12, borderRadius: 14, backgroundColor: '#FFF5DF', padding: 13 },
  commentText: { marginTop: 4, color: '#6B5B3D', fontSize: 13, lineHeight: 19 },
  actions: { marginTop: 16, gap: 10 },
});
