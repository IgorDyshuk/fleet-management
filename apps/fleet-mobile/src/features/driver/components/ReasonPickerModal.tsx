import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors } from '@/constants/theme';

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
  onClosed?(): void;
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
  onClosed,
  loading = false,
  destructive = false,
}: ReasonPickerModalProps<T>) {
  const [hasTriedToContinue, setHasTriedToContinue] = useState(false);
  const requiresComment = selectedReason === 'other';
  const canConfirm = Boolean(selectedReason) && (!requiresComment || Boolean(comment.trim()));
  const shouldShowCommentError =
    hasTriedToContinue && requiresComment && !comment.trim();

  const close = () => {
    setHasTriedToContinue(false);
    onCancel();
  };

  return (
    <DriverModal
      footer={
        <View style={styles.footer}>
          <ActionButton
            disabled={!selectedReason}
            loading={loading}
            onPress={() => {
              setHasTriedToContinue(true);
              if (canConfirm) {
                onConfirm();
              }
            }}
            variant={destructive ? 'danger' : 'primary'}
          >
            {confirmLabel}
          </ActionButton>
          <ActionButton disabled={loading} onPress={onCancel} variant="secondary">
            Скасувати
          </ActionButton>
        </View>
      }
      onClose={close}
      onClosed={onClosed}
      title={title}
      visible={visible}
    >
      <Text style={styles.description}>{description}</Text>
      <View style={styles.options}>
        {options.map((option) => {
          const isSelected = option.value === selectedReason;
          return (
            <Pressable
              accessibilityLabel={`Причина: ${option.label}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              key={option.value}
              onPress={() => {
                setHasTriedToContinue(false);
                onSelect(option.value);
              }}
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
        <>
          <TextInput
            accessibilityLabel="Короткий опис іншої причини"
            multiline
            onChangeText={(value) => {
              setHasTriedToContinue(false);
              onChangeComment(value);
            }}
            placeholder="Коротко опишіть причину"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, shouldShowCommentError && styles.inputError]}
            value={comment}
          />
          {shouldShowCommentError ? (
            <Text accessibilityRole="alert" style={styles.validationError}>
              Коротко опишіть іншу причину
            </Text>
          ) : null}
        </>
      ) : null}
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  description: {
    color: colors.textSecondary,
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
    borderColor: colors.borderInteractive,
    borderRadius: 14,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
  },
  optionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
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
    borderColor: colors.borderInteractive,
    borderRadius: 99,
  },
  radioSelected: {
    borderColor: colors.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 99,
    backgroundColor: colors.primary,
  },
  optionText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  optionTextSelected: {
    color: colors.primary,
    fontWeight: '800',
  },
  input: {
    minHeight: 96,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 14,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    padding: 14,
    textAlignVertical: 'top',
  },
  inputError: { borderColor: colors.dangerBorder },
  validationError: {
    marginTop: 6,
    color: colors.dangerStrong,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  footer: {
    gap: 10,
  },
});
