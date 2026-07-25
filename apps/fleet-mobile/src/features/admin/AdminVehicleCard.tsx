import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, shadows } from '@/constants/theme';

import {
  type VehicleCapacity,
  type VehicleDto,
  type VehicleStatus,
} from './adminVehiclesModel';

const capacityLabels: Record<VehicleCapacity, string> = {
  standard: 'Стандартний',
  xl: 'XL',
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
  }
> = {
  available: {
    backgroundColor: colors.successSoft,
    color: colors.successStrong,
  },
  inactive: {
    backgroundColor: colors.surfaceMuted,
    color: colors.textSecondary,
  },
  in_use: {
    backgroundColor: colors.successSoft,
    color: colors.successStrong,
  },
  maintenance: {
    backgroundColor: colors.dangerSoft,
    color: colors.danger,
  },
};

export const getVehicleCapacityLabel = (capacity: VehicleCapacity) =>
  capacityLabels[capacity];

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

const createVehicleAccessibilityLabel = (vehicle: VehicleDto) =>
  [
    vehicle.registrationNumber,
    vehicle.name,
    getVehicleCapacityLabel(vehicle.capacity).toLocaleLowerCase('uk-UA'),
    getVehicleDriverLabel(vehicle),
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
      <View style={styles.mainColumn}>
        <Text
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={styles.registrationNumber}
        >
          {vehicle.registrationNumber}
        </Text>
        <View style={styles.vehicleDescriptionRow}>
          <Text
            maxFontSizeMultiplier={1.2}
            numberOfLines={1}
            style={styles.vehicleName}
          >
            {vehicle.name}
          </Text>
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={styles.capacityLabel}
          >
            {getVehicleCapacityLabel(vehicle.capacity)}
          </Text>
        </View>
      </View>

      <Text
        maxFontSizeMultiplier={1.15}
        numberOfLines={1}
        style={styles.driverName}
      >
        {getVehicleDriverLabel(vehicle)}
      </Text>

      <View style={styles.trailing}>
        <View style={[styles.statusPill, { backgroundColor: status.backgroundColor }]}>
          <Text
            maxFontSizeMultiplier={1.12}
            numberOfLines={1}
            style={[styles.statusText, { color: status.color }]}
          >
            {getVehicleStatusLabel(vehicle.status)}
          </Text>
        </View>
        {vehicle.status === 'maintenance' ? (
          <SymbolView
            accessibilityLabel="Борт перебуває на ремонті"
            fallback={<Text style={styles.warningFallback}>!</Text>}
            name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }}
            size={19}
            tintColor={colors.danger}
          />
        ) : isInteractive ? (
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[
              styles.chevron,
              vehicle.status === 'inactive' && styles.chevronMuted,
            ]}
          >
            ›
          </Text>
        ) : null}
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
    minHeight: 93,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    ...shadows.card,
  },
  mainColumn: {
    flex: 1.04,
    minWidth: 0,
  },
  registrationNumber: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 21,
  },
  vehicleDescriptionRow: {
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  vehicleName: {
    minWidth: 0,
    flexShrink: 1,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  capacityLabel: {
    flexShrink: 0,
    color: colors.primaryText,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 15,
  },
  driverName: {
    flex: 0.98,
    minWidth: 0,
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
    textAlign: 'left',
  },
  trailing: {
    minWidth: 86,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 7,
  },
  statusPill: {
    maxWidth: 98,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 14,
  },
  chevron: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: '400',
    lineHeight: 28,
  },
  chevronMuted: { color: colors.textSecondary },
  warningFallback: {
    color: colors.danger,
    fontSize: 15,
    fontWeight: '900',
  },
  pressed: { opacity: 0.78 },
});
