import {
  PROJECT_TIME_ZONE,
  type VehicleOperationalStatus,
} from '@project-fleet/shared';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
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
    users,
    vehicles,
    shifts,
    isBusy,
    refresh,
    endShift,
    signOut,
  } = useFleet();

  const activeShifts = shifts.filter((shift) => shift.status === 'active');
  const readyVehicles = vehicles.filter(
    (vehicle) => vehicle.operationalStatus === 'ready',
  ).length;

  const handleExit = () => {
    signOut();
    router.replace('/');
  };

  if (!currentUser || currentUser.role !== 'logist') {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Потрібен вхід логіста</Text>
          <Text style={styles.emptyText}>Поверніться на головний екран і оберіть роль.</Text>
          <ActionButton onPress={handleExit}>На головну</ActionButton>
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
            <Text style={styles.title}>{currentUser.fullName}</Text>
          </View>
          <View style={styles.headerAction}>
            <ActionButton onPress={handleExit} variant="ghost">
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
  safeArea: { flex: 1, backgroundColor: '#F4F7FA' },
  container: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  eyebrow: { color: '#60809D', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { marginTop: 4, color: '#142A3C', fontSize: 24, fontWeight: '800' },
  headerAction: { width: 90 },
  metrics: { marginTop: 24, flexDirection: 'row', gap: 8 },
  metricCard: { flex: 1, minHeight: 88, justifyContent: 'center', borderWidth: 1, borderColor: '#D9E2EA', borderRadius: 16, backgroundColor: '#FFFFFF', padding: 13 },
  metricValue: { color: '#173C5E', fontSize: 25, fontWeight: '800' },
  metricLabel: { marginTop: 4, color: '#718292', fontSize: 10, lineHeight: 14 },
  sectionHeader: { marginTop: 28, marginBottom: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionTitle: { color: '#172B3D', fontSize: 20, fontWeight: '800' },
  sectionHint: { marginTop: 3, color: '#718292', fontSize: 12 },
  refreshAction: { width: 104 },
  vehicleList: { gap: 12 },
  vehicleCard: { borderWidth: 1, borderColor: '#D8E2EA', borderRadius: 19, backgroundColor: '#FFFFFF', padding: 17 },
  vehicleHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  vehicleBoard: { color: '#172B3D', fontSize: 19, fontWeight: '800' },
  vehicleModel: { marginTop: 3, color: '#607386', fontSize: 12 },
  statusPill: { borderRadius: 99, backgroundColor: '#E4F4EC', paddingHorizontal: 10, paddingVertical: 6 },
  statusPillWarning: { backgroundColor: '#F8E8E8' },
  statusText: { color: '#267354', fontSize: 10, fontWeight: '800' },
  statusTextWarning: { color: '#9B4A4A' },
  divider: { marginVertical: 15, height: 1, backgroundColor: '#E8EDF2' },
  shiftRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  metaLabel: { color: '#81909E', fontSize: 10, fontWeight: '700' },
  driverName: { marginTop: 4, color: '#25445E', fontSize: 15, fontWeight: '800' },
  timeBlock: { alignItems: 'flex-end' },
  timeValue: { marginTop: 4, color: '#25445E', fontSize: 14, fontWeight: '700' },
  forceAction: { marginTop: 16 },
  noShiftRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  offlineDot: { width: 8, height: 8, borderRadius: 99, backgroundColor: '#A7B3BD' },
  noShiftText: { color: '#718292', fontSize: 13 },
  note: { marginTop: 20, borderRadius: 18, backgroundColor: '#E4EDF4', padding: 17 },
  noteTitle: { color: '#25445E', fontSize: 14, fontWeight: '800' },
  noteText: { marginTop: 5, color: '#587086', fontSize: 13, lineHeight: 20 },
  centered: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  emptyTitle: { color: '#172B3D', fontSize: 24, fontWeight: '800' },
  emptyText: { color: '#617487', fontSize: 15, lineHeight: 22 },
});
