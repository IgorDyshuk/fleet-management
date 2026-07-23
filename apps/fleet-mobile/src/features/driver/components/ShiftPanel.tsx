import type { AuthSessionUser, DriverShift, Vehicle } from '@project-fleet/shared';
import { getAuthUserDisplayName } from '@project-fleet/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, shadows } from '@/constants/theme';

import { formatShiftDuration, formatTime } from '../driverUtils';

interface ShiftPanelProps {
  active: boolean;
  user: AuthSessionUser;
  shift: DriverShift;
  vehicle: Vehicle;
}

export function ShiftPanel({
  active,
  user,
  shift,
  vehicle,
}: ShiftPanelProps) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (!active) {
      return undefined;
    }

    const updateNow = () => setNow(Date.now());
    const initialTimer = setTimeout(updateNow, 0);
    const interval = setInterval(updateNow, 60_000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [active]);

  return (
    <View style={styles.container}>
      <View style={styles.pageHeader}>
        <Text style={styles.driverName}>{getAuthUserDisplayName(user)}</Text>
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
  driverName: { color: colors.text, fontSize: 22, fontWeight: '800' },
  activeCard: { borderRadius: 22, backgroundColor: colors.primary, padding: 20, ...shadows.card },
  activeBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 99, backgroundColor: colors.primaryElevated, paddingHorizontal: 10, paddingVertical: 7 },
  activeDot: { width: 7, height: 7, borderRadius: 99, backgroundColor: colors.successOnPrimary },
  activeBadgeText: { color: colors.successOnPrimary, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  board: { marginTop: 18, color: colors.onPrimary, fontSize: 30, fontWeight: '800' },
  model: { marginTop: 3, color: colors.onPrimaryMuted, fontSize: 15 },
  plate: { marginTop: 12, color: colors.onPrimary, fontSize: 15, fontWeight: '800' },
  metrics: { marginTop: 22, flexDirection: 'row', gap: 9 },
  metric: { flex: 1, borderRadius: 14, backgroundColor: colors.primaryMetric, padding: 12 },
  metricLabel: { color: colors.onPrimarySubtle, fontSize: 10, fontWeight: '700' },
  metricValue: { marginTop: 4, color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  infoCard: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.surface, padding: 16, ...shadows.card },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  infoRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  infoLabel: { color: colors.textMuted, fontSize: 12 },
  onlineBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 99, backgroundColor: colors.successSoft, paddingHorizontal: 9, paddingVertical: 6 },
  onlineDot: { width: 7, height: 7, borderRadius: 99, backgroundColor: colors.successDot },
  onlineText: { color: colors.success, fontSize: 10, fontWeight: '800' },
});
