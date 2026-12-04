import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

import {
  type VehicleServiceClass,
  type VehicleDto,
  type VehicleStatus,
} from './adminVehiclesModel';

const serviceClassLabels: Record<VehicleServiceClass, string> = {
  standard: 'Стандартний',
  vip: 'VIP',
};

const statusLabels: Record<VehicleStatus, string> = {
  available: 'Вільний',
  inactive: 'Неактивний',
  in_use: 'У зміні',
  maintenance: 'Ремонт',
};

const statusTone: Record<
  VehicleStatus,
  {
    backgroundColor: string;
    color: string;
    dotColor: string;
  }
> = {
  available: {
    backgroundColor: colors.successSoft,
    color: colors.success,
    dotColor: colors.successDot,
  },
  inactive: {
    backgroundColor: colors.surfaceMuted,
    color: colors.textSecondary,
    dotColor: colors.borderInteractive,
  },
  in_use: {
    backgroundColor: colors.infoSoft,
    color: colors.info,
    dotColor: colors.info,
  },
  maintenance: {
    backgroundColor: colors.warningSoft,
    color: colors.warning,
    dotColor: colors.warningAccent,
  },
};

export const getVehicleServiceClassLabel = (serviceClass: VehicleServiceClass) =>
  serviceClassLabels[serviceClass];

export const getVehicleStatusLabel = (status: VehicleStatus) =>
  statusLabels[status];

const reportVehicleInvariantProblems = (vehicle: VehicleDto) => {
  if (!__DEV__) {
    return;
  }

  if (vehicle.activeShift && vehicle.status !== 'in_use') {
    console.warn(
      `[Project Fleet] Vehicle ${vehicle.id} has activeShift without status=in_use.`,
    );
  }

  if (!vehicle.isActive && vehicle.status !== 'inactive') {
    console.warn(
      `[Project Fleet] Vehicle ${vehicle.id} is inactive without status=inactive.`,
    );
  }
};

export const getVehicleDriverLabel = (vehicle: VehicleDto) => {
  if (vehicle.status === 'in_use' && !vehicle.assignedDriver && __DEV__) {
    console.warn(
      `[Project Fleet] Vehicle ${vehicle.id} has status=in_use without assignedDriver.`,
    );
  }

  if (vehicle.assignedDriver) {
    return vehicle.assignedDriver.fullName;
  }

  if (vehicle.status === 'available') {
    return 'Вільний';
  }

  return '—';
};

export const getVehicleActiveShiftLabel = (vehicle: VehicleDto) => {
  if (!vehicle.activeShift) {
    return '—';
  }

  const startedAt = new Date(vehicle.activeShift.startedAt);
  const dateLabel = Number.isNaN(startedAt.getTime())
    ? null
    : `${String(startedAt.getDate()).padStart(2, '0')}.${String(
        startedAt.getMonth() + 1,
      ).padStart(2, '0')}, ${String(startedAt.getHours()).padStart(
        2,
        '0',
      )}:${String(startedAt.getMinutes()).padStart(2, '0')}`;
  const shiftNumberMatch = vehicle.activeShift.id.match(/(\d+)$/);
  const shiftNumber = shiftNumberMatch?.[1] ?? vehicle.activeShift.id;

  return dateLabel ? `№${shiftNumber} з ${dateLabel}` : `№${shiftNumber}`;
};

const createVehicleAccessibilityLabel = (vehicle: VehicleDto) =>
  [
    vehicle.registrationNumber,
    vehicle.name,
    getVehicleServiceClassLabel(vehicle.serviceClass).toLocaleLowerCase('uk-UA'),
    getVehicleDriverLabel(vehicle),
    getVehicleActiveShiftLabel(vehicle),
    getVehicleStatusLabel(vehicle.status).toLocaleLowerCase('uk-UA'),
  ].join(', ');

export function AdminVehicleCard({
  onPress,
  testID,
  vehicle,
}: {
  testID?: string;
  vehicle: VehicleDto;
  onPress?: (vehicleId: string) => void;
}) {
  reportVehicleInvariantProblems(vehicle);
  const status = statusTone[vehicle.status];
  const isInteractive = Boolean(onPress);
  const hasActiveShift = Boolean(vehicle.activeShift && vehicle.assignedDriver);
  const content = (
    <>
      <View style={styles.topRow}>
        <View style={styles.vehicleIdentity}>
          <View
            style={[styles.statusDot, { backgroundColor: status.dotColor }]}
          />
          <View style={styles.titleColumn}>
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={styles.vehicleName}
            >
              {vehicle.name}
            </Text>
            <View style={styles.vehicleMetaRow}>
              <Text
                maxFontSizeMultiplier={1.15}
                numberOfLines={1}
                style={styles.registrationNumber}
              >
                {vehicle.registrationNumber}
              </Text>
              <View style={styles.serviceClassBadge}>
                <Text style={styles.serviceClassText}>
                  {getVehicleServiceClassLabel(vehicle.serviceClass)}
                </Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.statusGroup}>
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: status.backgroundColor },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.12}
              numberOfLines={2}
              style={[styles.statusText, { color: status.color }]}
            >
              {vehicle.archivedAt ? 'В архіві' : getVehicleStatusLabel(vehicle.status)}
            </Text>
          </View>
          {isInteractive ? (
            <SymbolView
              fallback={<Text style={styles.chevronFallback}>›</Text>}
              name={{
                ios: 'chevron.right',
                android: 'chevron_right',
                web: 'chevron_right',
              }}
              size={18}
              tintColor={colors.textSecondary}
            />
          ) : null}
        </View>
      </View>

      {vehicle.status === 'maintenance' ? (
        <View style={styles.repairBlock}>
          <SymbolView
            accessibilityLabel="Борт перебуває на ремонті"
            fallback={<Text style={styles.repairFallback}>⌕</Text>}
            name={{
              ios: 'wrench.and.screwdriver',
              android: 'build',
              web: 'build',
            }}
            size={20}
            tintColor={colors.danger}
          />
          <View style={styles.repairCopy}>
            <Text style={styles.repairLabel}>Несправність</Text>
            <Text style={styles.repairText}>Потрібна діагностика</Text>
          </View>
        </View>
      ) : (
        <View style={styles.detailsRow}>
          <View style={styles.detailColumn}>
            <Text maxFontSizeMultiplier={1.15} style={styles.detailLabel}>
              {hasActiveShift ? 'Водій на зміні' : 'Водій'}
            </Text>
            <Text
              maxFontSizeMultiplier={1.15}
              numberOfLines={2}
              style={styles.detailValue}
            >
              {hasActiveShift
                ? vehicle.assignedDriver?.fullName
                : 'Немає активної зміни'}
            </Text>
          </View>
          <View style={styles.columnDivider} />
          <View style={styles.detailColumn}>
            <Text maxFontSizeMultiplier={1.15} style={styles.detailLabel}>
              Активна зміна
            </Text>
            <Text
              maxFontSizeMultiplier={1.15}
              numberOfLines={2}
              style={styles.detailValue}
            >
              {getVehicleActiveShiftLabel(vehicle)}
            </Text>
          </View>
        </View>
      )}
    </>
  );

  if (!isInteractive) {
    return (
      <View
        accessibilityLabel={createVehicleAccessibilityLabel(vehicle)}
        style={styles.card}
        testID={testID}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={createVehicleAccessibilityLabel(vehicle)}
      accessibilityRole="button"
      onPress={() => onPress?.(vehicle.id)}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
    padding: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  vehicleIdentity: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  statusDot: {
    width: 10,
    height: 10,
    flexShrink: 0,
    marginTop: 7,
    borderRadius: 5,
  },
  titleColumn: {
    flex: 1,
    minWidth: 0,
  },
  vehicleName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 21,
  },
  vehicleMetaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  registrationNumber: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
  },
  serviceClassBadge: {
    borderRadius: 6,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  serviceClassText: {
    color: colors.textSecondary,
    fontSize: 9,
    fontWeight: '800',
  },
  statusGroup: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statusBadge: {
    maxWidth: 104,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  statusText: {
    fontSize: 9,
    fontWeight: '800',
    lineHeight: 11,
    textAlign: 'center',
  },
  detailsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 17,
  },
  detailColumn: {
    flex: 1,
    minWidth: 0,
  },
  columnDivider: {
    width: 1,
    marginVertical: 1,
    backgroundColor: colors.divider,
  },
  detailLabel: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 12,
  },
  detailValue: {
    marginTop: 4,
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 17,
  },
  repairBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 20,
    paddingTop: 2,
    paddingBottom: 3,
  },
  repairCopy: { flex: 1 },
  repairLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
  repairText: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  repairFallback: {
    color: colors.danger,
    fontSize: 18,
    fontWeight: '800',
  },
  chevronFallback: {
    color: colors.textSecondary,
    fontSize: 25,
    fontWeight: '500',
    lineHeight: 24,
  },
  pressed: { opacity: 0.78 },
});
