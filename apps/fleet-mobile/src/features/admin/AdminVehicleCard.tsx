import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, shadows } from '@/constants/theme';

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
    color: string;
    dotColor: string;
  }
> = {
  available: {
    color: colors.successStrong,
    dotColor: colors.successStrong,
  },
  inactive: {
    color: colors.textSecondary,
    dotColor: colors.textSecondary,
  },
  in_use: {
    color: colors.info,
    dotColor: colors.info,
  },
  maintenance: {
    color: colors.warningAccent,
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
  const content = (
    <>
      <View style={styles.topRow}>
        <View style={styles.vehicleIdentity}>
          <View style={styles.iconBox}>
            <SymbolView
              fallback={<Text style={styles.iconFallback}>▣</Text>}
              name={{ ios: 'car', android: 'directions_car', web: 'directions_car' }}
              size={21}
              tintColor={colors.primary}
            />
          </View>
          <View style={styles.titleColumn}>
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={styles.registrationNumber}
            >
              {vehicle.registrationNumber}
            </Text>
            <Text
              maxFontSizeMultiplier={1.15}
              numberOfLines={1}
              style={styles.vehicleSubtitle}
            >
              {vehicle.name} · {getVehicleServiceClassLabel(vehicle.serviceClass)}
            </Text>
          </View>
        </View>

        <View style={styles.statusGroup}>
          <View style={[styles.statusDot, { backgroundColor: status.dotColor }]} />
          <Text
            maxFontSizeMultiplier={1.12}
            numberOfLines={1}
            style={[styles.statusText, { color: status.color }]}
          >
            {getVehicleStatusLabel(vehicle.status)}
          </Text>
          {vehicle.status === 'maintenance' ? (
            <SymbolView
              accessibilityLabel="Борт перебуває на ремонті"
              fallback={<Text style={styles.warningFallback}>!</Text>}
              name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }}
              size={16}
              tintColor={colors.danger}
            />
          ) : null}
          {isInteractive ? <Text style={styles.chevron}>›</Text> : null}
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.detailsRow}>
        <View style={styles.detailColumn}>
          <Text maxFontSizeMultiplier={1.15} style={styles.detailLabel}>
            Водій
          </Text>
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={styles.detailValue}
          >
            {getVehicleDriverLabel(vehicle)}
          </Text>
        </View>
        <View style={[styles.detailColumn, styles.detailColumnRight]}>
          <Text
            maxFontSizeMultiplier={1.15}
            style={[styles.detailLabel, styles.detailTextRight]}
          >
            Активна зміна
          </Text>
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={[styles.detailValue, styles.detailTextRight]}
          >
            {getVehicleActiveShiftLabel(vehicle)}
          </Text>
        </View>
      </View>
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
    minHeight: 116,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...shadows.card,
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
    alignItems: 'center',
    gap: 11,
  },
  iconBox: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
  },
  iconFallback: {
    color: colors.primary,
    fontSize: 17,
    fontWeight: '800',
  },
  titleColumn: {
    flex: 1,
    minWidth: 0,
  },
  registrationNumber: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
  },
  vehicleSubtitle: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  statusGroup: {
    minWidth: 88,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
    paddingTop: 4,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 14,
  },
  divider: {
    height: 1,
    marginTop: 10,
    marginBottom: 10,
    backgroundColor: colors.divider,
  },
  detailsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  detailColumn: {
    flex: 1,
    minWidth: 0,
  },
  detailColumnRight: {
    alignItems: 'flex-end',
  },
  detailLabel: {
    color: colors.textSecondary,
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 12,
  },
  detailValue: {
    marginTop: 3,
    color: colors.text,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 15,
  },
  detailTextRight: {
    textAlign: 'right',
  },
  warningFallback: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '900',
  },
  chevron: {
    marginLeft: 1,
    color: colors.primary,
    fontSize: 25,
    fontWeight: '500',
    lineHeight: 25,
  },
  pressed: { opacity: 0.78 },
});
