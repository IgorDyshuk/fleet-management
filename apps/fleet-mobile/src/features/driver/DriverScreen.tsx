import type {
  BreakdownReason,
  DriverTrip,
  UrgentRejectionReason,
  VehicleOperationalStatus,
} from '@project-fleet/shared';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { useFleet } from '@/state/FleetProvider';

import { ConfirmModal } from './components/ConfirmModal';
import { DriverModal } from './components/DriverModal';
import { PlanList } from './components/PlanList';
import { ReasonPickerModal } from './components/ReasonPickerModal';
import { ShiftPanel } from './components/ShiftPanel';
import { SignOutModal } from './components/SignOutModal';
import { TripCard } from './components/TripCard';
import { TripDetailsModal } from './components/TripDetailsModal';
import { UrgentTripModal } from './components/UrgentTripModal';
import {
  getCurrentTrip,
  getDriverTrips,
  getOtherVehicles,
  getPendingUrgentTrip,
  getPlanTrips,
  getShiftEndBlockingReason,
  isVehicleAvailable,
} from './driverSelectors';
import { tripActionCopy } from './driverUtils';

type DriverTab = 'trips' | 'shift';

const statusCopy: Record<VehicleOperationalStatus, string> = {
  ready: 'Готовий до роботи',
  sanitation: 'Санітарна обробка',
  repair: 'Автомобіль у ремонті',
  inactive: 'Автомобіль неактивний',
};

const breakdownOptions = [
  { value: 'engine', label: 'Двигун' },
  { value: 'wheel', label: 'Колесо' },
  { value: 'accident', label: 'ДТП' },
  { value: 'electrical', label: 'Електрообладнання' },
  { value: 'other', label: 'Інша причина' },
] as const satisfies readonly { value: BreakdownReason; label: string }[];

export function DriverScreen() {
  const insets = useSafeAreaInsets();
  const {
    currentUser,
    users,
    vehicles,
    shifts,
    trips,
    isBusy,
    startShift,
    endShift,
    acceptUrgentTrip,
    rejectUrgentTrip,
    advanceTrip,
    reportBreakdown,
    signOut,
    clearError,
  } = useFleet();
  const [activeTab, setActiveTab] = useState<DriverTab>('trips');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [showStartConfirmation, setShowStartConfirmation] = useState(false);
  const [keysConfirmed, setKeysConfirmed] = useState(false);
  const [tripToAdvance, setTripToAdvance] = useState<DriverTrip | null>(null);
  const [tripToInspect, setTripToInspect] = useState<DriverTrip | null>(null);
  const [showEndShift, setShowEndShift] = useState(false);
  const [showSignOut, setShowSignOut] = useState(false);
  const [signOutAcknowledged, setSignOutAcknowledged] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [breakdownReason, setBreakdownReason] = useState<BreakdownReason | null>(null);
  const [breakdownComment, setBreakdownComment] = useState('');
  const [dismissedShiftNoticeId, setDismissedShiftNoticeId] = useState<string | null>(null);

  const activeShifts = useMemo(
    () => shifts.filter((shift) => shift.status === 'active'),
    [shifts],
  );
  const currentShift = activeShifts.find(
    (shift) => shift.driverId === currentUser?.id,
  );
  const currentVehicle = vehicles.find(
    (vehicle) => vehicle.id === currentShift?.vehicleId,
  );
  const lastDriverShift = shifts.find((shift) => shift.driverId === currentUser?.id);

  const driverTrips = useMemo(
    () => getDriverTrips(trips, currentShift),
    [currentShift, trips],
  );

  const pendingUrgent = getPendingUrgentTrip(driverTrips);
  const currentTrip = useMemo(() => getCurrentTrip(driverTrips), [driverTrips]);
  const planTrips = getPlanTrips(driverTrips, currentTrip);
  const shiftEndBlockingReason = getShiftEndBlockingReason(driverTrips);

  const selectedVehicle = vehicles.find(
    (vehicle) => vehicle.id === selectedVehicleId,
  );
  const lastVehicle = vehicles.find(
    (vehicle) => vehicle.id === currentUser?.lastVehicleId,
  );
  const otherVehicles = getOtherVehicles(vehicles, lastVehicle?.id);
  const lastVehicleOccupiedShift = lastVehicle
    ? activeShifts.find((shift) => shift.vehicleId === lastVehicle.id)
    : undefined;
  const lastVehicleOccupiedBy = users.find(
    (user) => user.id === lastVehicleOccupiedShift?.driverId,
  );
  const isLastVehicleAvailable = lastVehicle
    ? isVehicleAvailable(lastVehicle, activeShifts)
    : false;

  const handleExit = () => {
    signOut();
    router.replace('/');
  };

  const openStartConfirmation = (vehicleId: string) => {
    clearError();
    setSelectedVehicleId(vehicleId);
    setKeysConfirmed(false);
    setShowStartConfirmation(true);
  };

  const confirmStartShift = async () => {
    if (!selectedVehicle || !keysConfirmed) {
      return;
    }

    if (await startShift(selectedVehicle.id)) {
      setShowStartConfirmation(false);
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      setActiveTab('trips');
    }
  };

  const closeStartConfirmation = () => {
    clearError();
    setShowStartConfirmation(false);
    setSelectedVehicleId(null);
    setKeysConfirmed(false);
  };

  const confirmAdvanceTrip = async () => {
    if (!tripToAdvance) {
      return;
    }

    if (await advanceTrip(tripToAdvance.id)) {
      setTripToAdvance(null);
    }
  };

  const confirmEndShift = async () => {
    if (!currentShift) {
      return;
    }

    const success = await endShift(currentShift.id);
    setShowEndShift(false);
    if (success) {
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      setActiveTab('trips');
    }
  };

  const openSignOut = () => {
    clearError();
    setSignOutAcknowledged(false);
    setShowSignOut(true);
  };

  const closeSignOut = () => {
    clearError();
    setSignOutAcknowledged(false);
    setShowSignOut(false);
  };

  const returnToTripsFromSignOut = () => {
    closeSignOut();
    setActiveTab('trips');
  };

  const signOutWithoutEndingShift = () => {
    if (!signOutAcknowledged) {
      return;
    }

    setShowSignOut(false);
    setSignOutAcknowledged(false);
    handleExit();
  };

  const endShiftAndSignOut = async () => {
    if (!currentShift || shiftEndBlockingReason) {
      return;
    }

    if (await endShift(currentShift.id)) {
      setShowSignOut(false);
      setSignOutAcknowledged(false);
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      handleExit();
    }
  };

  const confirmBreakdown = async () => {
    if (!currentShift || !breakdownReason) {
      return;
    }

    if (
      await reportBreakdown(
        currentShift.id,
        breakdownReason,
        breakdownComment,
      )
    ) {
      setShowBreakdown(false);
      setBreakdownReason(null);
      setBreakdownComment('');
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      setActiveTab('trips');
    }
  };

  const closeBreakdown = () => {
    clearError();
    setShowBreakdown(false);
    setBreakdownReason(null);
    setBreakdownComment('');
  };

  const handleUrgentTimeout = useCallback(async () => {
    if (pendingUrgent) {
      return rejectUrgentTrip(pendingUrgent.id, 'timeout');
    }
    return false;
  }, [pendingUrgent, rejectUrgentTrip]);

  if (!currentUser || currentUser.role !== 'driver') {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Потрібен вхід водія</Text>
          <Text style={styles.emptyText}>Поверніться на головний екран і оберіть роль.</Text>
          <ActionButton onPress={handleExit}>На головну</ActionButton>
        </View>
      </SafeAreaView>
    );
  }

  if (!currentShift || !currentVehicle) {
    const showForcedNotice =
      lastDriverShift?.endReason === 'logist_forced' &&
      lastDriverShift.id !== dismissedShiftNoticeId;
    const showBreakdownNotice =
      lastDriverShift?.endReason === 'breakdown' &&
      lastDriverShift.id !== dismissedShiftNoticeId;

    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.selectionWorkspace}>
          <ScrollView contentContainerStyle={[styles.container, styles.selectionContent]}>
            <View style={styles.header}>
              <View>
                <Text style={styles.eyebrow}>ВОДІЙ • НЕ НА ЗМІНІ</Text>
                <Text style={styles.title}>{currentUser.fullName}</Text>
              </View>
              <Pressable onPress={handleExit} style={styles.headerButton}>
                <Text style={styles.headerButtonText}>Вийти</Text>
              </Pressable>
            </View>

            {showForcedNotice || showBreakdownNotice ? (
              <View style={styles.noticeCard}>
                <Text style={styles.noticeTitle}>
                  {showForcedNotice ? 'Зміну завершив логіст' : 'Поломку передано логісту'}
                </Text>
                <Text style={styles.noticeText}>
                  {showForcedNotice
                    ? 'Борт звільнено. Якщо це помилка, зв’яжіться з офісом.'
                    : 'Борт переведено в ремонт, а незавершені рейси повернуто логісту.'}
                </Text>
                <Pressable
                  onPress={() => setDismissedShiftNoticeId(lastDriverShift?.id ?? null)}
                  style={styles.noticeButton}
                >
                  <Text style={styles.noticeButtonText}>Зрозуміло</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.introCard}>
              <Text style={styles.introTitle}>Початок робочого дня</Text>
              <Text style={styles.introText}>
                Оберіть автомобіль, який ви фізично приймаєте. Завдання надходитимуть
                на телефон через активну зміну цього борта.
              </Text>
            </View>

            {lastVehicle ? (
              <View style={styles.lastVehicleSection}>
                <Text style={styles.sectionEyebrow}>ВАШ ОСТАННІЙ БОРТ</Text>
                <View style={styles.quickVehicleCard}>
                  <View>
                    <Text style={styles.quickVehicleBoard}>{lastVehicle.boardNumber}</Text>
                    <Text style={styles.quickVehicleModel}>{lastVehicle.model}</Text>
                    <Text style={styles.quickVehiclePlate}>{lastVehicle.plateNumber}</Text>
                    <Text
                      style={[
                        styles.quickVehicleStatus,
                        !isLastVehicleAvailable && styles.quickVehicleStatusUnavailable,
                      ]}
                    >
                      {lastVehicleOccupiedShift
                        ? lastVehicleOccupiedBy
                          ? `Борт уже на зміні: ${lastVehicleOccupiedBy.fullName}`
                          : 'Борт уже на зміні'
                        : statusCopy[lastVehicle.operationalStatus]}
                    </Text>
                  </View>
                  <View style={styles.quickAction}>
                    <ActionButton
                      disabled={!isLastVehicleAvailable}
                      onPress={() => openStartConfirmation(lastVehicle.id)}
                    >
                      Прийняти знову
                    </ActionButton>
                  </View>
                </View>
              </View>
            ) : null}

            <View style={styles.listHeader}>
              <Text style={styles.sectionTitle}>Оберіть інший борт</Text>
              <Text style={styles.sectionCounter}>{otherVehicles.length} у списку</Text>
            </View>

            <View style={styles.vehicleList}>
            {otherVehicles.map((vehicle) => {
              const occupiedShift = activeShifts.find(
                (shift) => shift.vehicleId === vehicle.id,
              );
              const occupiedBy = users.find(
                (user) => user.id === occupiedShift?.driverId,
              );
              const isAvailable = isVehicleAvailable(vehicle, activeShifts);
              const isSelected = selectedVehicleId === vehicle.id;

              return (
                <Pressable
                  disabled={!isAvailable}
                  key={vehicle.id}
                  onPress={() => {
                    clearError();
                    setSelectedVehicleId(vehicle.id);
                  }}
                  style={({ pressed }) => [
                    styles.vehicleCard,
                    isSelected && styles.vehicleCardSelected,
                    !isAvailable && styles.vehicleCardDisabled,
                    pressed && isAvailable && styles.vehicleCardPressed,
                  ]}
                >
                  <View style={styles.vehicleTopRow}>
                    <View style={styles.vehicleCopy}>
                      <Text style={styles.vehicleBoard}>{vehicle.boardNumber}</Text>
                      <Text style={styles.vehicleModel}>{vehicle.model}</Text>
                    </View>
                    <View style={[styles.radio, isSelected && styles.radioSelected]}>
                      {isSelected ? <View style={styles.radioInner} /> : null}
                    </View>
                  </View>
                  <Text style={styles.vehiclePlate}>{vehicle.plateNumber}</Text>
                  <Text
                    style={[
                      styles.vehicleStatus,
                      !isAvailable && styles.vehicleStatusUnavailable,
                    ]}
                  >
                    {occupiedBy
                      ? `Борт уже на зміні: ${occupiedBy.fullName}`
                      : statusCopy[vehicle.operationalStatus]}
                  </Text>
                  {occupiedBy ? (
                    <Text style={styles.vehicleHelp}>Для звільнення зверніться до логіста.</Text>
                  ) : null}
                </Pressable>
              );
              })}
            </View>

          </ScrollView>

          <View
            style={[
              styles.selectionFooter,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <ActionButton
              disabled={
                !selectedVehicle ||
                !isVehicleAvailable(selectedVehicle, activeShifts)
              }
              onPress={() => {
                if (selectedVehicle) {
                  openStartConfirmation(selectedVehicle.id);
                }
              }}
            >
              Продовжити з обраним бортом
            </ActionButton>
          </View>
        </View>

        <DriverModal
          footer={
            <View style={styles.modalFooter}>
              <ActionButton
                disabled={!keysConfirmed}
                loading={isBusy}
                onPress={() => void confirmStartShift()}
              >
                Почати зміну
              </ActionButton>
              <ActionButton
                disabled={isBusy}
                onPress={closeStartConfirmation}
                variant="secondary"
              >
                Скасувати
              </ActionButton>
            </View>
          }
          onClose={closeStartConfirmation}
          title="Почати зміну"
          visible={showStartConfirmation}
        >
          {selectedVehicle ? (
            <>
              <View style={styles.confirmVehicleCard}>
                <Text style={styles.confirmBoard}>{selectedVehicle.boardNumber}</Text>
                <Text style={styles.confirmModel}>{selectedVehicle.model}</Text>
                <Text style={styles.confirmPlate}>{selectedVehicle.plateNumber}</Text>
              </View>
              <Pressable
                onPress={() => setKeysConfirmed((value) => !value)}
                style={styles.checkboxRow}
              >
                <View style={[styles.checkbox, keysConfirmed && styles.checkboxChecked]}>
                  {keysConfirmed ? <Text style={styles.checkmark}>✓</Text> : null}
                </View>
                <Text style={styles.checkboxText}>
                  Підтверджую, що прийняв автомобіль і ключі
                </Text>
              </Pressable>
            </>
          ) : null}
        </DriverModal>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.workspace}>
        <ScrollView contentContainerStyle={styles.workspaceContent}>
          {activeTab === 'trips' ? (
            <>
              <View style={styles.contentHeading}>
                <Text style={styles.contentTitle}>Поточний рейс</Text>
                <Text style={styles.contentHint}>Головна дія завжди показана першою</Text>
              </View>

              {currentTrip ? (
                <TripCard
                  loading={isBusy}
                  onRequestAdvance={setTripToAdvance}
                  onRequestBreakdown={() => {
                    clearError();
                    setShowBreakdown(true);
                  }}
                  trip={currentTrip}
                />
              ) : (
                <View style={styles.waitingCard}>
                  <View style={styles.waitingIcon}>
                    <Text style={styles.waitingIconText}>✓</Text>
                  </View>
                  <Text style={styles.waitingTitle}>Нових рейсів немає</Text>
                  <Text style={styles.waitingText}>
                    Ви на зміні. Нове завдання з’явиться тут автоматично.
                  </Text>
                </View>
              )}

              <View style={styles.planHeader}>
                <Text style={styles.sectionTitle}>Мій план на сьогодні</Text>
                <Text style={styles.sectionCounter}>{planTrips.length} рейси</Text>
              </View>
              <PlanList onOpenTrip={setTripToInspect} trips={planTrips} />
            </>
          ) : (
            <ShiftPanel
              shift={currentShift}
              user={currentUser}
              vehicle={currentVehicle}
            />
          )}

        </ScrollView>

        {activeTab === 'shift' ? (
          <View style={styles.shiftActionsBar}>
            <ActionButton
              disabled={isBusy}
              onPress={() => {
                clearError();
                setShowBreakdown(true);
              }}
              variant="danger"
            >
              Повідомити про поломку
            </ActionButton>
            <ActionButton
              loading={isBusy}
              onPress={() => {
                clearError();
                setShowEndShift(true);
              }}
              variant="secondary"
            >
              Завершити зміну
            </ActionButton>
            <ActionButton disabled={isBusy} onPress={openSignOut} variant="ghost">
              Вийти з облікового запису
            </ActionButton>
          </View>
        ) : null}

        <View
          style={[
            styles.tabBar,
            { paddingBottom: Math.max(insets.bottom - 6, 8) },
          ]}
        >
          <Pressable
            onPress={() => setActiveTab('trips')}
            style={[styles.tab, activeTab === 'trips' && styles.tabActive]}
          >
            <Text style={[styles.tabText, activeTab === 'trips' && styles.tabTextActive]}>
              Рейси
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveTab('shift')}
            style={[styles.tab, activeTab === 'shift' && styles.tabActive]}
          >
            <Text style={[styles.tabText, activeTab === 'shift' && styles.tabTextActive]}>
              Зміна
            </Text>
          </Pressable>
        </View>
      </View>

      {pendingUrgent ? (
        <UrgentTripModal
          key={pendingUrgent.id}
          loading={isBusy}
          onAccept={() => acceptUrgentTrip(pendingUrgent.id)}
          onReject={(reason: UrgentRejectionReason, comment?: string) =>
            rejectUrgentTrip(pendingUrgent.id, reason, comment)
          }
          onTimeout={handleUrgentTimeout}
          trip={pendingUrgent}
        />
      ) : null}

      <ConfirmModal
        confirmLabel={tripToAdvance ? tripActionCopy[tripToAdvance.status]?.label ?? 'Підтвердити' : 'Підтвердити'}
        description={tripToAdvance ? tripActionCopy[tripToAdvance.status]?.confirmation ?? '' : ''}
        loading={isBusy}
        onCancel={() => setTripToAdvance(null)}
        onConfirm={() => void confirmAdvanceTrip()}
        title="Оновити статус рейсу"
        visible={Boolean(tripToAdvance)}
      />

      <ConfirmModal
        confirmLabel="Завершити зміну"
        description={`${currentVehicle.boardNumber} буде звільнено. Майбутні планові рейси залишаться закріпленими за бортом.`}
        loading={isBusy}
        onCancel={() => setShowEndShift(false)}
        onConfirm={() => void confirmEndShift()}
        title="Завершити зміну?"
        visible={showEndShift}
      />

      <SignOutModal
        acknowledged={signOutAcknowledged}
        blockingReason={shiftEndBlockingReason}
        loading={isBusy}
        onCancel={closeSignOut}
        onChangeAcknowledged={setSignOutAcknowledged}
        onEndShiftAndSignOut={() => void endShiftAndSignOut()}
        onReturnToTrips={returnToTripsFromSignOut}
        onSignOutWithoutEnding={signOutWithoutEndingShift}
        vehicle={currentVehicle}
        visible={showSignOut}
      />

      <ReasonPickerModal<BreakdownReason>
        comment={breakdownComment}
        confirmLabel="Повідомити про поломку"
        description="Автомобіль буде переведений у ремонт, зміна завершиться, а незавершені рейси повернуться логісту."
        destructive
        loading={isBusy}
        onCancel={closeBreakdown}
        onChangeComment={setBreakdownComment}
        onConfirm={() => void confirmBreakdown()}
        onSelect={(reason) => {
          setBreakdownReason(reason);
          if (reason !== 'other') {
            setBreakdownComment('');
          }
        }}
        options={breakdownOptions}
        selectedReason={breakdownReason}
        title="Що сталося з автомобілем?"
        visible={showBreakdown}
      />

      <TripDetailsModal onClose={() => setTripToInspect(null)} trip={tripToInspect} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F1F5F8' },
  workspace: { flex: 1 },
  selectionWorkspace: { flex: 1 },
  container: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 36 },
  selectionContent: { paddingBottom: 126 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  eyebrow: { color: '#60809D', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { marginTop: 4, color: '#142A3C', fontSize: 24, fontWeight: '800' },
  headerButton: { borderRadius: 12, backgroundColor: '#E2EBF2', paddingHorizontal: 13, paddingVertical: 10 },
  headerButtonText: { color: '#315B83', fontSize: 12, fontWeight: '800' },
  noticeCard: { marginTop: 18, borderRadius: 17, backgroundColor: '#E7F1F7', padding: 16 },
  noticeTitle: { color: '#244B68', fontSize: 15, fontWeight: '800' },
  noticeText: { marginTop: 5, color: '#577086', fontSize: 13, lineHeight: 19 },
  noticeButton: { alignSelf: 'flex-start', marginTop: 12, borderRadius: 10, backgroundColor: '#D2E3EE', paddingHorizontal: 12, paddingVertical: 8 },
  noticeButtonText: { color: '#285775', fontSize: 11, fontWeight: '800' },
  introCard: { marginTop: 22, borderRadius: 19, backgroundColor: '#173C5E', padding: 19 },
  introTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  introText: { marginTop: 7, color: '#D6E4EE', fontSize: 13, lineHeight: 20 },
  lastVehicleSection: { marginTop: 24 },
  sectionEyebrow: { color: '#678096', fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  quickVehicleCard: { marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderWidth: 1, borderColor: '#C9DBE8', borderRadius: 18, backgroundColor: '#EAF3F9', padding: 16 },
  quickVehicleBoard: { color: '#173C5E', fontSize: 19, fontWeight: '800' },
  quickVehicleModel: { marginTop: 3, color: '#577087', fontSize: 12 },
  quickVehiclePlate: { marginTop: 7, color: '#294F6A', fontSize: 13, fontWeight: '800' },
  quickVehicleStatus: { marginTop: 6, color: '#267354', fontSize: 10, fontWeight: '700' },
  quickVehicleStatusUnavailable: { color: '#9B4A4A' },
  quickAction: { width: 145, alignSelf: 'center' },
  listHeader: { marginTop: 27, marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sectionTitle: { color: '#172B3D', fontSize: 19, fontWeight: '800' },
  sectionCounter: { color: '#718292', fontSize: 12 },
  vehicleList: { gap: 11 },
  vehicleCard: { borderWidth: 1, borderColor: '#D8E2EA', borderRadius: 18, backgroundColor: '#FFFFFF', padding: 16 },
  vehicleCardSelected: { borderWidth: 2, borderColor: '#2F6F9F', padding: 15, backgroundColor: '#F4F9FD' },
  vehicleCardDisabled: { opacity: 0.58 },
  vehicleCardPressed: { transform: [{ scale: 0.99 }] },
  vehicleTopRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  vehicleCopy: { flex: 1 },
  vehicleBoard: { color: '#172B3D', fontSize: 18, fontWeight: '800' },
  vehicleModel: { marginTop: 3, color: '#607386', fontSize: 12 },
  vehiclePlate: { marginTop: 11, color: '#344F67', fontSize: 13, fontWeight: '700' },
  vehicleStatus: { marginTop: 6, color: '#267354', fontSize: 11, fontWeight: '700' },
  vehicleStatusUnavailable: { color: '#9B4A4A' },
  vehicleHelp: { marginTop: 4, color: '#7F6D6D', fontSize: 10 },
  radio: { width: 23, height: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#B9C8D5', borderRadius: 99 },
  radioSelected: { borderColor: '#2F6F9F' },
  radioInner: { width: 11, height: 11, borderRadius: 99, backgroundColor: '#2F6F9F' },
  selectionFooter: { borderTopWidth: 1, borderTopColor: '#DCE5EC', backgroundColor: '#FFFFFF', paddingHorizontal: 20, paddingTop: 12 },
  modalFooter: { gap: 10 },
  confirmVehicleCard: { borderRadius: 17, backgroundColor: '#173C5E', padding: 18 },
  confirmBoard: { color: '#FFFFFF', fontSize: 25, fontWeight: '800' },
  confirmModel: { marginTop: 4, color: '#C9DBE9', fontSize: 14 },
  confirmPlate: { marginTop: 13, color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  checkboxRow: { marginTop: 15, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#D9E2E9', borderRadius: 15, backgroundColor: '#FFFFFF', padding: 14 },
  checkbox: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#AEBFCB', borderRadius: 7 },
  checkboxChecked: { borderColor: '#2F6F9F', backgroundColor: '#2F6F9F' },
  checkmark: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
  checkboxText: { flex: 1, color: '#40586C', fontSize: 13, fontWeight: '700', lineHeight: 19 },
  workspaceContent: { paddingHorizontal: 16, paddingBottom: 24 },
  shiftActionsBar: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#DCE5EC',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
  },
  contentHeading: { marginTop: 8, marginBottom: 12 },
  contentTitle: { color: '#172B3D', fontSize: 20, fontWeight: '800' },
  contentHint: { marginTop: 3, color: '#758694', fontSize: 11 },
  waitingCard: { alignItems: 'center', borderWidth: 1, borderColor: '#DCE5EC', borderRadius: 21, backgroundColor: '#FFFFFF', paddingHorizontal: 22, paddingVertical: 32 },
  waitingIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 99, backgroundColor: '#E2F2EA' },
  waitingIconText: { color: '#287456', fontSize: 23, fontWeight: '900' },
  waitingTitle: { marginTop: 14, color: '#1D3549', fontSize: 18, fontWeight: '800' },
  waitingText: { marginTop: 6, color: '#718493', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  planHeader: { marginTop: 24, marginBottom: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tabBar: { flexDirection: 'row', gap: 7, borderTopWidth: 1, borderTopColor: '#DCE5EC', backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingTop: 7, paddingBottom: 8 },
  tab: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  tabActive: { backgroundColor: '#173C5E' },
  tabText: { color: '#6B7F90', fontSize: 12, fontWeight: '800' },
  tabTextActive: { color: '#FFFFFF' },
  centered: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  emptyTitle: { color: '#172B3D', fontSize: 24, fontWeight: '800' },
  emptyText: { color: '#617487', fontSize: 15, lineHeight: 22 },
});
