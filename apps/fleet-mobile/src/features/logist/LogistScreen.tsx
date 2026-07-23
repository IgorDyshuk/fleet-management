import {
  PROJECT_TIME_ZONE,
  getAuthUserDisplayName,
  type VehicleOperationalStatus,
} from '@project-fleet/shared';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { useAuth } from '@/state/AuthProvider';
import { useFleet } from '@/state/FleetProvider';

const statusCopy: Record<VehicleOperationalStatus, string> = {
  ready: 'Готовий',
  sanitation: 'Обробка',
  repair: 'Ремонт',
  inactive: 'Неактивний',
};

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: PROJECT_TIME_ZONE,
  });

export default function LogistScreen() {
  const {
    currentUser,
    isBusy: isAuthBusy,
    signOut,
    clearError: clearAuthError,
  } = useAuth();
  const {
    users,
    vehicles,
    shifts,
    isBusy: isFleetBusy,
    refresh,
    endShift,
  } = useFleet();
  const isBusy = isAuthBusy || isFleetBusy;

  const activeShifts = shifts.filter((shift) => shift.status === 'active');
  const readyVehicles = vehicles.filter(
    (vehicle) => vehicle.operationalStatus === 'ready',
  ).length;

  const handleExit = async () => {
    clearAuthError();
    if (await signOut({ activeShiftHandling: 'none' })) {
      router.replace('/');
    }
  };

  if (!currentUser || currentUser.role !== 'logist') {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Потрібен вхід логіста</Text>
          <Text style={styles.emptyText}>Увійдіть до облікового запису логіста.</Text>
          <ActionButton onPress={() => void handleExit()}>На головну</ActionButton>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>ЛОГІСТ</Text>
            <Text style={styles.title}>{getAuthUserDisplayName(currentUser)}</Text>
          </View>
          <View style={styles.headerAction}>
            <ActionButton onPress={() => void handleExit()} variant="ghost">
              Вийти
            </ActionButton>
          </View>
        </View>

        <View style={styles.metrics}>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{vehicles.length}</Text>
            <Text style={styles.metricLabel}>Усього бортів</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{activeShifts.length}</Text>
            <Text style={styles.metricLabel}>На зміні</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{readyVehicles}</Text>
            <Text style={styles.metricLabel}>Технічно готові</Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionTitle}>Автопарк</Text>
            <Text style={styles.sectionHint}>Актуальний стан змін без карти</Text>
          </View>
          <View style={styles.refreshAction}>
            <ActionButton loading={isBusy} onPress={() => void refresh()} variant="secondary">
              Оновити
            </ActionButton>
          </View>
        </View>

        <View style={styles.vehicleList}>
          {vehicles.map((vehicle) => {
            const shift = activeShifts.find(
              (candidate) => candidate.vehicleId === vehicle.id,
            );
            const driver = users.find((user) => user.id === shift?.driverId);

            return (
              <View key={vehicle.id} style={styles.vehicleCard}>
                <View style={styles.vehicleHeader}>
                  <View>
                    <Text style={styles.vehicleBoard}>{vehicle.boardNumber}</Text>
                    <Text style={styles.vehicleModel}>{vehicle.model}</Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      vehicle.operationalStatus !== 'ready' && styles.statusPillWarning,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        vehicle.operationalStatus !== 'ready' && styles.statusTextWarning,
                      ]}
                    >
                      {statusCopy[vehicle.operationalStatus]}
                    </Text>
                  </View>
                </View>

                <View style={styles.divider} />

                {shift && driver ? (
                  <>
                    <View style={styles.shiftRow}>
                      <View>
                        <Text style={styles.metaLabel}>Водій на зміні</Text>
                        <Text style={styles.driverName}>{driver.fullName}</Text>
                      </View>
                      <View style={styles.timeBlock}>
                        <Text style={styles.metaLabel}>З</Text>
                        <Text style={styles.timeValue}>{formatTime(shift.startedAt)}</Text>
                      </View>
                    </View>
                    <View style={styles.forceAction}>
                      <ActionButton
                        loading={isBusy}
                        onPress={() => void endShift(shift.id)}
                        variant="danger"
                      >
                        Примусово завершити зміну
                      </ActionButton>
                    </View>
                  </>
                ) : (
                  <View style={styles.noShiftRow}>
                    <View style={styles.offlineDot} />
                    <Text style={styles.noShiftText}>Водій не прийняв цей борт</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>

        <View style={styles.note}>
          <Text style={styles.noteTitle}>Наступний крок</Text>
          <Text style={styles.noteText}>
            До цього екрана додамо чергу замовлень і призначення замовлення на
            конкретний борт. Карта з’явиться після Core MVP.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  container: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  eyebrow: { color: colors.textSecondary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { marginTop: 4, color: colors.text, fontSize: 24, fontWeight: '800' },
  headerAction: { width: 90 },
  metrics: { marginTop: 24, flexDirection: 'row', gap: 8 },
  metricCard: { flex: 1, minHeight: 88, justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface, padding: 13, ...shadows.card },
  metricValue: { color: colors.primary, fontSize: 25, fontWeight: '800' },
  metricLabel: { marginTop: 4, color: colors.textMuted, fontSize: 10, lineHeight: 14 },
  sectionHeader: { marginTop: 28, marginBottom: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  sectionHint: { marginTop: 3, color: colors.textMuted, fontSize: 12 },
  refreshAction: { width: 104 },
  vehicleList: { gap: 12 },
  vehicleCard: { borderWidth: 1, borderColor: colors.border, borderRadius: 19, backgroundColor: colors.surface, padding: 17, ...shadows.card },
  vehicleHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  vehicleBoard: { color: colors.text, fontSize: 19, fontWeight: '800' },
  vehicleModel: { marginTop: 3, color: colors.textMuted, fontSize: 12 },
  statusPill: { borderRadius: 99, backgroundColor: colors.successSoft, paddingHorizontal: 10, paddingVertical: 6 },
  statusPillWarning: { backgroundColor: colors.dangerSoft },
  statusText: { color: colors.success, fontSize: 10, fontWeight: '800' },
  statusTextWarning: { color: colors.danger },
  divider: { marginVertical: 15, height: 1, backgroundColor: colors.divider },
  shiftRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  metaLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  driverName: { marginTop: 4, color: colors.text, fontSize: 15, fontWeight: '800' },
  timeBlock: { alignItems: 'flex-end' },
  timeValue: { marginTop: 4, color: colors.text, fontSize: 14, fontWeight: '700' },
  forceAction: { marginTop: 16 },
  noShiftRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  offlineDot: { width: 8, height: 8, borderRadius: 99, backgroundColor: colors.borderInteractive },
  noShiftText: { color: colors.textMuted, fontSize: 13 },
  note: { marginTop: 20, borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.primarySoft, padding: 17 },
  noteTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  noteText: { marginTop: 5, color: colors.textSecondary, fontSize: 13, lineHeight: 20 },
  centered: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: '800' },
  emptyText: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
});
