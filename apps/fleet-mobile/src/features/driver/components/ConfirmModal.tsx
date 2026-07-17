import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors } from '@/constants/theme';

import { DriverModal } from './DriverModal';

interface ConfirmModalProps {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm(): void;
  onCancel(): void;
  loading?: boolean;
  destructive?: boolean;
}

export function ConfirmModal({
  visible,
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  loading = false,
  destructive = false,
}: ConfirmModalProps) {
  return (
    <DriverModal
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
            Скасувати
          </ActionButton>
        </View>
      }
      onClose={onCancel}
      title={title}
      visible={visible}
    >
      <Text style={styles.description}>{description}</Text>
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
});
