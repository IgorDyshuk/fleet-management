import type { Vehicle } from '@project-fleet/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors } from '@/constants/theme';

import { DriverModal } from './DriverModal';

interface SignOutModalProps {
  visible: boolean;
  vehicle: Vehicle;
  acknowledged: boolean;
  blockingReason: string | null;
  loading: boolean;
  onChangeAcknowledged(value: boolean): void;
  onEndShiftAndSignOut(): void;
  onSignOutWithoutEnding(): void;
  onReturnToTrips(): void;
  onCancel(): void;
  onClosed?(): void;
}

export function SignOutModal({
  visible,
  vehicle,
  acknowledged,
  blockingReason,
  loading,
  onChangeAcknowledged,
  onEndShiftAndSignOut,
  onSignOutWithoutEnding,
  onReturnToTrips,
  onCancel,
  onClosed,
}: SignOutModalProps) {
  return (
    <DriverModal
      dismissible={!loading}
      footer={
        <View style={styles.footer}>
          {blockingReason ? (
            <ActionButton disabled={loading} onPress={onReturnToTrips}>
              Повернутися до рейсів
            </ActionButton>
          ) : (
            <ActionButton loading={loading} onPress={onEndShiftAndSignOut}>
              Завершити зміну та вийти
            </ActionButton>
          )}
          <ActionButton
            disabled={!acknowledged || loading}
            onPress={onSignOutWithoutEnding}
            variant="secondary"
          >
            Вийти без завершення зміни
          </ActionButton>
          <ActionButton disabled={loading} onPress={onCancel} variant="ghost">
            Скасувати
          </ActionButton>
        </View>
      }
      onClose={onCancel}
      onClosed={onClosed}
      closingAnimationSpeed="fast"
      title="Вийти з облікового запису?"
      visible={visible}
    >
      <View style={styles.shiftCard}>
        <View style={styles.shiftBadge}>
          <View style={styles.shiftDot} />
          <Text style={styles.shiftBadgeText}>АКТИВНА ЗМІНА</Text>
        </View>
        <Text style={styles.board}>{vehicle.boardNumber}</Text>
        <Text style={styles.vehicle}>{vehicle.model}</Text>
        <Text style={styles.plate}>{vehicle.plateNumber}</Text>
      </View>

      {blockingReason ? (
        <View style={styles.blockingCard}>
          <Text style={styles.blockingTitle}>Борт зараз не можна здати</Text>
          <Text style={styles.blockingText}>{blockingReason}</Text>
        </View>
      ) : (
        <View style={styles.endShiftCard}>
          <Text style={styles.endShiftTitle}>Завершити зміну та вийти</Text>
          <Text style={styles.endShiftText}>
            Зміна завершиться, а борт стане доступним іншому водієві. Майбутні
            планові рейси залишаться закріпленими за автомобілем.
          </Text>
        </View>
      )}

      <View style={styles.keepShiftCard}>
        <Text style={styles.keepShiftTitle}>Вийти, залишивши зміну активною</Text>
        <Text style={styles.keepShiftText}>
          Обліковий запис закриється, але борт залишиться закріпленим за вами.
          Після повторного входу застосунок відновить активну зміну.
        </Text>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: acknowledged }}
          onPress={() => onChangeAcknowledged(!acknowledged)}
          style={({ pressed }) => [
            styles.checkboxRow,
            acknowledged && styles.checkboxRowChecked,
            pressed && styles.checkboxRowPressed,
          ]}
        >
          <View style={[styles.checkbox, acknowledged && styles.checkboxChecked]}>
            {acknowledged ? <Text style={styles.checkmark}>✓</Text> : null}
          </View>
          <Text style={styles.checkboxText}>
            Я розумію, що зміна залишиться активною, а борт — закріпленим за мною.
          </Text>
        </Pressable>
      </View>

    </DriverModal>
  );
}

const styles = StyleSheet.create({
  shiftCard: { borderRadius: 18, backgroundColor: colors.primary, padding: 17 },
  shiftBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 99, backgroundColor: colors.primaryElevated, paddingHorizontal: 9, paddingVertical: 6 },
  shiftDot: { width: 7, height: 7, borderRadius: 99, backgroundColor: colors.successOnPrimary },
  shiftBadgeText: { color: colors.successOnPrimary, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  board: { marginTop: 13, color: colors.onPrimary, fontSize: 22, fontWeight: '800' },
  vehicle: { marginTop: 3, color: colors.onPrimaryMuted, fontSize: 13 },
  plate: { marginTop: 8, color: colors.onPrimary, fontSize: 13, fontWeight: '800' },
  endShiftCard: { marginTop: 13, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 16, backgroundColor: colors.primarySoft, padding: 15 },
  endShiftTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  endShiftText: { marginTop: 5, color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  blockingCard: { marginTop: 13, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 16, backgroundColor: colors.warningSoft, padding: 15 },
  blockingTitle: { color: colors.warning, fontSize: 14, fontWeight: '800' },
  blockingText: { marginTop: 5, color: colors.warning, fontSize: 12, lineHeight: 18 },
  keepShiftCard: { marginTop: 13, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 16, backgroundColor: colors.surface, padding: 15 },
  keepShiftTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  keepShiftText: { marginTop: 5, color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  checkboxRow: { marginTop: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 13, backgroundColor: colors.surfaceMuted, padding: 12 },
  checkboxRowChecked: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  checkboxRowPressed: { opacity: 0.78 },
  checkbox: { width: 23, height: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.borderInteractive, borderRadius: 7 },
  checkboxChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
  checkmark: { color: colors.onPrimary, fontSize: 14, fontWeight: '900' },
  checkboxText: { flex: 1, color: colors.textSecondary, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  footer: { gap: 9 },
});
