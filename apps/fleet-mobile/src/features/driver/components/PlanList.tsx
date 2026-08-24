import type { DriverTrip } from '@project-fleet/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

import { getPlanTripSections } from '../driverSelectors';
import { driverTripStatusLabel, formatTime } from '../driverUtils';

interface PlanListProps {
  trips: DriverTrip[];
  onOpenTrip(trip: DriverTrip): void;
}

export function PlanList({ trips, onOpenTrip }: PlanListProps) {
  const sections = getPlanTripSections(trips);

  if (!sections.length) {
    return (
      <View style={styles.emptyCard}>
        <Text style={styles.emptyTitle}>План поки порожній</Text>
        <Text style={styles.emptyText}>Нові призначення з’являться тут автоматично.</Text>
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {sections.map((section) => (
        <View key={section.key} style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {section.key === 'awaiting' ? 'Очікують виконання' : 'Завершені'} ({section.trips.length})
            </Text>
            <View style={styles.sectionRule} />
          </View>
          <View style={styles.sectionCards}>
            {section.trips.map((trip) => {
              const isCompleted = trip.status === 'completed';
              return (
                <Pressable
                  key={trip.id}
                  onPress={() => onOpenTrip(trip)}
                  style={({ pressed }) => [
                    styles.card,
                    isCompleted && styles.cardCompleted,
                    pressed && styles.cardPressed,
                  ]}
                >
                  <View style={styles.timeBlock}>
                    <Text style={styles.time}>{formatTime(trip.scheduledAt)}</Text>
                    <Text style={styles.priority}>
                      {trip.priority === 'urgent' ? 'ТЕРМІНОВИЙ' : 'ПЛАНОВИЙ'}
                    </Text>
                  </View>
                  <View style={styles.copy}>
                    <View style={styles.titleRow}>
                      <Text style={styles.orderNumber}>{trip.orderNumber}</Text>
                      <Text style={[styles.status, isCompleted && styles.statusCompleted]}>
                        {driverTripStatusLabel[trip.status]}
                      </Text>
                    </View>
                    <Text style={styles.operation}>{trip.operationName}</Text>
                    <Text numberOfLines={2} style={styles.address}>
                      {trip.pickupAddress}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 18 },
  section: { gap: 9 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  sectionRule: { flex: 1, height: 1, backgroundColor: colors.divider },
  sectionCards: { gap: 10 },
  card: { flexDirection: 'row', gap: 13, borderWidth: 1, borderColor: colors.border, borderRadius: 17, backgroundColor: colors.surface, padding: 14 },
  cardCompleted: { opacity: 0.66 },
  cardPressed: { transform: [{ scale: 0.99 }], opacity: 0.8 },
  timeBlock: { width: 68 },
  time: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  priority: { marginTop: 5, color: colors.textMuted, fontSize: 8, fontWeight: '800', letterSpacing: 0.4 },
  copy: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  orderNumber: { color: colors.text, fontSize: 15, fontWeight: '800' },
  status: { color: colors.success, fontSize: 9, fontWeight: '800' },
  statusCompleted: { color: colors.textMuted },
  operation: { marginTop: 4, color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  address: { marginTop: 5, color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  emptyCard: { borderWidth: 1, borderColor: colors.border, borderRadius: 17, backgroundColor: colors.surface, padding: 18 },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  emptyText: { marginTop: 5, color: colors.textMuted, fontSize: 12, lineHeight: 18 },
});
