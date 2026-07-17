import type { DriverShift, FleetUser, Vehicle } from '@project-fleet/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatShiftDuration, formatTime } from '../driverUtils';

interface ShiftPanelProps {
  user: FleetUser;
  shift: DriverShift;
  vehicle: Vehicle;
}

export function ShiftPanel({
  user,
  shift,
  vehicle,
}: ShiftPanelProps) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const updateNow = () => setNow(Date.now());
    const initialTimer = setTimeout(updateNow, 0);
    const interval = setInterval(updateNow, 60_000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.pageHeader}>
        <Text style={styles.driverName}>{user.fullName}</Text>
      </View>

      <View style={styles.activeCard}>
        <View style={styles.activeBadge}>
          <View style={styles.activeDot} />
          <Text style={styles.activeBadgeText}>ЗМІНА АКТИВНА</Text>
        </View>
        <Text style={styles.board}>{vehicle.boardNumber}</Text>
        <Text style={styles.model}>{vehicle.model}</Text>
        <Text style={styles.plate}>{vehicle.plateNumber}</Text>

        <View style={styles.metrics}>
          <View style={styles.metric}>
            <Text style={styles.metricLabel}>Початок</Text>
            <Text style={styles.metricValue}>{formatTime(shift.startedAt)}</Text>
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricLabel}>Тривалість</Text>
            <Text style={styles.metricValue}>
              {formatShiftDuration(
                shift.startedAt,
                now ?? Date.parse(shift.startedAt),
              )}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.infoCard}>
        <Text style={styles.sectionTitle}>Стан застосунку</Text>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>З’єднання</Text>
          <View style={styles.onlineBadge}>
            <View style={styles.onlineDot} />
            <Text style={styles.onlineText}>Онлайн</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  pageHeader: { paddingTop: 10, paddingHorizontal: 4, paddingBottom: 4 },
  driverName: { color: '#142A3C', fontSize: 22, fontWeight: '800' },
  activeCard: { borderRadius: 22, backgroundColor: '#173C5E', padding: 20 },
  activeBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 99, backgroundColor: '#285575', paddingHorizontal: 10, paddingVertical: 7 },
  activeDot: { width: 7, height: 7, borderRadius: 99, backgroundColor: '#68D39D' },
  activeBadgeText: { color: '#D8F4E6', fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  board: { marginTop: 18, color: '#FFFFFF', fontSize: 30, fontWeight: '800' },
  model: { marginTop: 3, color: '#C9DBE9', fontSize: 15 },
  plate: { marginTop: 12, color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  metrics: { marginTop: 22, flexDirection: 'row', gap: 9 },
  metric: { flex: 1, borderRadius: 14, backgroundColor: '#244E70', padding: 12 },
  metricLabel: { color: '#8FB0C9', fontSize: 10, fontWeight: '700' },
  metricValue: { marginTop: 4, color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  infoCard: { borderWidth: 1, borderColor: '#DCE5EC', borderRadius: 18, backgroundColor: '#FFFFFF', padding: 16 },
  sectionTitle: { color: '#1D3549', fontSize: 16, fontWeight: '800' },
  infoRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  infoLabel: { color: '#718493', fontSize: 12 },
  onlineBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 99, backgroundColor: '#E4F4EC', paddingHorizontal: 9, paddingVertical: 6 },
  onlineDot: { width: 7, height: 7, borderRadius: 99, backgroundColor: '#2D8A63' },
  onlineText: { color: '#267354', fontSize: 10, fontWeight: '800' },
});
