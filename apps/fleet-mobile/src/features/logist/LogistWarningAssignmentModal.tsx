import { SymbolView } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors } from '@/constants/theme';
import { DriverModal } from '@/features/driver/components/DriverModal';

interface LogistWarningAssignmentModalProps {
  boardNumber: string;
  cancelLabel: string;
  confirmLabel: string;
  description: string;
  errorMessage?: string | null;
  loading?: boolean;
  onCancel(): void;
  onConfirm(): void;
  visible: boolean;
}

export function LogistWarningAssignmentModal({
  boardNumber,
  cancelLabel,
  confirmLabel,
  description,
  errorMessage = null,
  loading = false,
  onCancel,
  onConfirm,
  visible,
}: LogistWarningAssignmentModalProps) {
  return (
    <DriverModal
      eyebrow="ПЕРЕВІРКА ГРАФІКА"
      footer={
        <View style={styles.footer}>
          <ActionButton loading={loading} onPress={onConfirm} variant="primary">
            {confirmLabel}
          </ActionButton>
          <ActionButton disabled={loading} onPress={onCancel} variant="secondary">
            {cancelLabel}
          </ActionButton>
        </View>
      }
      onClose={onCancel}
      title="Підтвердити призначення?"
      visible={visible}
    >
      <View style={styles.boardCard}>
        <SymbolView name={{ android: 'directions_car', ios: 'car.fill', web: 'directions_car' }} size={19} tintColor={colors.primary} />
        <View style={styles.boardCopy}>
          <Text style={styles.boardLabel}>Обраний борт</Text>
          <Text style={styles.boardNumber}>{boardNumber}</Text>
        </View>
      </View>

      <View accessibilityRole="alert" style={styles.warningCard}>
        <View style={styles.warningIcon}>
          <SymbolView name={{ android: 'warning_amber', ios: 'exclamationmark.triangle.fill', web: 'warning' }} size={20} tintColor={colors.attentionAccent} />
        </View>
        <View style={styles.warningCopy}>
          <Text style={styles.warningTitle}>Ризик у графіку</Text>
          <Text style={styles.warningDescription}>{description}</Text>
        </View>
      </View>

      <View style={styles.noteCard}>
        <SymbolView name={{ android: 'info', ios: 'info.circle', web: 'info' }} size={18} tintColor={colors.info} />
        <Text style={styles.noteText}>Замовлення буде призначено на цей борт попри можливу затримку.</Text>
      </View>

      {errorMessage ? (
        <View accessibilityRole="alert" style={styles.errorCard}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  footer: {
    gap: 10,
  },
  boardCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    padding: 12,
  },
  boardCopy: {
    flex: 1,
    minWidth: 0,
  },
  boardLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  boardNumber: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 2,
  },
  warningCard: {
    alignItems: 'flex-start',
    backgroundColor: colors.attentionAccentSoft,
    borderColor: colors.attentionAccent,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    padding: 13,
  },
  warningIcon: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 18,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  warningCopy: {
    flex: 1,
    minWidth: 0,
  },
  warningTitle: {
    color: colors.attentionAccent,
    fontSize: 14,
    fontWeight: '800',
  },
  warningDescription: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    marginTop: 4,
  },
  noteCard: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  noteText: {
    color: colors.textSecondary,
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  errorCard: {
    backgroundColor: colors.dangerSurface,
    borderColor: colors.dangerBorder,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 14,
    padding: 12,
  },
  errorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
});
