import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';
import { DriverModal } from '@/features/driver/components/DriverModal';

export interface AdminOptionSheetOption<Value extends string> {
  label: string;
  value: Value;
}

interface AdminOptionSheetProps<Value extends string> {
  actionError?: string | null;
  description: string;
  loading: boolean;
  options: readonly AdminOptionSheetOption<Value>[];
  title: string;
  value: Value | undefined;
  visible: boolean;
  onClose(): void;
  onClosed(): void;
  onSelect(value: Value): void;
}

export function AdminOptionSheet<Value extends string>({
  actionError = null,
  description,
  loading,
  onClose,
  onClosed,
  onSelect,
  options,
  title,
  value,
  visible,
}: AdminOptionSheetProps<Value>) {
  return (
    <DriverModal
      dismissible={!loading}
      onClose={onClose}
      onClosed={onClosed}
      title={title}
      visible={visible}
    >
      <Text style={styles.modalDescription}>{description}</Text>
      {options.map((option) => {
        const isSelected = value === option.value;
        return (
          <Pressable
            accessibilityLabel={`Обрати: ${option.label}`}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected, disabled: loading }}
            disabled={loading}
            key={option.value}
            onPress={() => onSelect(option.value)}
            style={({ pressed }) => [
              styles.optionRow,
              isSelected && styles.optionRowSelected,
              pressed && !loading && styles.pressed,
              loading && styles.disabled,
            ]}
          >
            <Text style={styles.optionLabel}>{option.label}</Text>
            <Text style={styles.optionMark}>{isSelected ? '✓' : ''}</Text>
          </Pressable>
        );
      })}
      {actionError ? (
        <View accessibilityRole="alert" style={styles.modalErrorCard}>
          <Text style={styles.actionErrorText}>{actionError}</Text>
        </View>
      ) : null}
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  modalDescription: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  modalErrorCard: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 16,
    backgroundColor: colors.dangerSurface,
    padding: 12,
  },
  actionErrorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  optionRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
  },
  optionRowSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  optionLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  optionMark: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.58 },
});
