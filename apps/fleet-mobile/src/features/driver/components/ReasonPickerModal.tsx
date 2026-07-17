import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';

import { DriverModal } from './DriverModal';

interface ReasonOption<T extends string> {
  value: T;
  label: string;
}

interface ReasonPickerModalProps<T extends string> {
  visible: boolean;
  title: string;
  description: string;
  options: readonly ReasonOption<T>[];
  selectedReason: T | null;
  comment: string;
  confirmLabel: string;
  onSelect(reason: T): void;
  onChangeComment(comment: string): void;
  onConfirm(): void;
  onCancel(): void;
  loading?: boolean;
  destructive?: boolean;
}

export function ReasonPickerModal<T extends string>({
  visible,
  title,
  description,
  options,
  selectedReason,
  comment,
  confirmLabel,
  onSelect,
  onChangeComment,
  onConfirm,
  onCancel,
  loading = false,
  destructive = false,
}: ReasonPickerModalProps<T>) {
  const requiresComment = selectedReason === 'other';
  const canConfirm = Boolean(selectedReason) && (!requiresComment || Boolean(comment.trim()));

  return (
    <DriverModal
      footer={
        <View style={styles.footer}>
          <ActionButton
            disabled={!canConfirm}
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
      <View style={styles.options}>
        {options.map((option) => {
          const isSelected = option.value === selectedReason;
          return (
            <Pressable
              key={option.value}
              onPress={() => onSelect(option.value)}
              style={({ pressed }) => [
                styles.option,
                isSelected && styles.optionSelected,
                pressed && styles.optionPressed,
              ]}
            >
              <View style={[styles.radio, isSelected && styles.radioSelected]}>
                {isSelected ? <View style={styles.radioInner} /> : null}
              </View>
              <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {requiresComment ? (
        <TextInput
          multiline
          onChangeText={onChangeComment}
          placeholder="Коротко опишіть причину"
          placeholderTextColor="#91A0AD"
          style={styles.input}
          value={comment}
        />
      ) : null}
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  description: {
    color: '#536B7E',
    fontSize: 14,
    lineHeight: 21,
  },
  options: {
    marginTop: 17,
    gap: 9,
  },
  option: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#D9E2E9',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
  },
  optionSelected: {
    borderColor: '#2F6F9F',
    backgroundColor: '#F1F7FB',
  },
  optionPressed: {
    opacity: 0.78,
  },
  radio: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#BBC9D4',
    borderRadius: 99,
  },
  radioSelected: {
    borderColor: '#2F6F9F',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 99,
    backgroundColor: '#2F6F9F',
  },
  optionText: {
    color: '#4A6073',
    fontSize: 14,
    fontWeight: '600',
  },
  optionTextSelected: {
    color: '#173C5E',
    fontWeight: '800',
  },
  input: {
    minHeight: 96,
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#D9E2E9',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    color: '#1F3548',
    fontSize: 14,
    lineHeight: 20,
    padding: 14,
    textAlignVertical: 'top',
  },
  footer: {
    gap: 10,
  },
});
