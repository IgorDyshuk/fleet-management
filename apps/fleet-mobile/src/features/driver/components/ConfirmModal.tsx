import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors } from '@/constants/theme';

import { DriverModal } from './DriverModal';

interface ConfirmModalProps {
  visible: boolean;
  closingAnimationSpeed?: 'default' | 'fast';
  closeSignal?: number;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm(): void;
  onCancel(): void;
  /** Called when the sheet is dismissed without choosing either footer action. */
  onDismiss?: () => void;
  onClosed?: () => void;
  loading?: boolean;
  destructive?: boolean;
  errorMessage?: string | null;
}

export function ConfirmModal({
  visible,
  closingAnimationSpeed,
  closeSignal,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Скасувати',
  onConfirm,
  onCancel,
  onDismiss,
  onClosed,
  loading = false,
  destructive = false,
  errorMessage = null,
}: ConfirmModalProps) {
  return (
    <DriverModal
      closingAnimationSpeed={closingAnimationSpeed}
      footer={
        <View style={styles.footer}>
          <ActionButton
            loading={loading}
            onPress={onConfirm}
            variant={destructive ? 'danger' : 'primary'}
          >
            {confirmLabel}
          </ActionButton>
          <ActionButton disabled={loading} onPress={onCancel} variant="secondary">
            {cancelLabel}
          </ActionButton>
        </View>
      }
      onClose={onDismiss ?? onCancel}
      onClosed={onClosed}
      closeSignal={closeSignal}
      title={title}
      visible={visible}
    >
      <Text style={styles.description}>{description}</Text>
      {errorMessage ? (
        <View accessibilityRole="alert" style={styles.errorCard}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  description: {
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 23,
  },
  footer: {
    gap: 10,
  },
  errorCard: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 14,
    backgroundColor: colors.dangerSurface,
    padding: 12,
  },
  errorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
});
