import { type RefObject, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { ConfirmModal } from '@/features/driver/components/ConfirmModal';

import {
  type AdminVehiclesService,
  type VehicleCapacity,
  type VehicleDto,
} from './adminVehiclesModel';
import { useAdminCreateVehicle } from './useAdminCreateVehicle';

interface AdminCreateVehicleScreenProps {
  bottomPadding: number;
  onBack(): void;
  onCreated(vehicle: VehicleDto): void;
  service: AdminVehiclesService;
}

export function AdminCreateVehicleScreen({
  bottomPadding,
  onBack,
  onCreated,
  service,
}: AdminCreateVehicleScreenProps) {
  const insets = useSafeAreaInsets();
  const nameRef = useRef<TextInput>(null);
  const registrationNumberRef = useRef<TextInput>(null);
  const {
    capacityOptions,
    fieldErrors,
    form,
    hasDraft,
    isCreating,
    setCapacity,
    setName,
    setRegistrationNumber,
    submit,
    submitAttempted,
    submitError,
  } = useAdminCreateVehicle(service);
  const [discardConfirmVisible, setDiscardConfirmVisible] = useState(false);
  const visibleFieldErrors = useMemo(() => {
    const errors = submitAttempted ? { ...fieldErrors } : {};

    if (submitError?.field) {
      errors[submitError.field] = submitError.message;
    }

    return errors;
  }, [fieldErrors, submitAttempted, submitError]);

  const requestBack = () => {
    if (hasDraft && !isCreating) {
      setDiscardConfirmVisible(true);
      return;
    }

    onBack();
  };

  const discardDraft = () => {
    setDiscardConfirmVisible(false);
    onBack();
  };

  const createVehicle = async () => {
    const createdVehicle = await submit();

    if (createdVehicle) {
      onCreated(createdVehicle);
      return;
    }

    if (!fieldErrors.name && !fieldErrors.registrationNumber) {
      return;
    }

    if (fieldErrors.name) {
      nameRef.current?.focus();
      return;
    }

    registrationNumberRef.current?.focus();
  };

  return (
    <>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: bottomPadding + insets.bottom + 22 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.scroll}
        >
          <AdminCreateVehicleHeader onBack={requestBack} />

          <Text maxFontSizeMultiplier={1.15} style={styles.description}>
            Додайте основні дані автомобіля. Після створення борт буде вільним і
            готовим до подальшого налаштування.
          </Text>

          <View style={styles.formCard}>
            <AdminCreateVehicleField
              autoCapitalize="words"
              error={visibleFieldErrors.name}
              inputRef={nameRef}
              label="Назва борта"
              onChangeText={setName}
              onSubmitEditing={() => registrationNumberRef.current?.focus()}
              placeholder="Mercedes Sprinter"
              returnKeyType="next"
              value={form.name}
            />

            <AdminCreateVehicleField
              autoCapitalize="characters"
              autoCorrect={false}
              error={visibleFieldErrors.registrationNumber}
              inputRef={registrationNumberRef}
              label="Державний номер"
              onChangeText={setRegistrationNumber}
              placeholder="AA 1234 PF"
              returnKeyType="done"
              value={form.registrationNumber}
            />

            <View style={styles.field}>
              <Text maxFontSizeMultiplier={1.15} style={styles.fieldLabel}>
                Габарит
              </Text>
              <View accessibilityRole="radiogroup" style={styles.capacityOptions}>
                {capacityOptions.map((option) => (
                  <AdminVehicleCapacityOption
                    isSelected={form.capacity === option.value}
                    key={option.value}
                    label={option.label}
                    onPress={() => setCapacity(option.value)}
                    value={option.value}
                  />
                ))}
              </View>
              {visibleFieldErrors.capacity ? (
                <Text
                  accessibilityRole="alert"
                  maxFontSizeMultiplier={1.15}
                  style={styles.fieldError}
                >
                  {visibleFieldErrors.capacity}
                </Text>
              ) : null}
            </View>
          </View>

          {submitError && !submitError.field ? (
            <View accessibilityRole="alert" style={styles.submitErrorCard}>
              <Text style={styles.submitErrorText}>{submitError.message}</Text>
              {submitError.actionLabel ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void createVehicle()}
                  style={({ pressed }) => [
                    styles.retryButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.retryButtonText}>
                    {submitError.actionLabel}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <View style={styles.saveCard}>
            <ActionButton
              accessibilityLabel="Додати борт"
              disabled={isCreating}
              loading={isCreating}
              onPress={() => void createVehicle()}
            >
              {isCreating ? 'Додаємо…' : 'Додати борт'}
            </ActionButton>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        cancelLabel="Продовжити заповнення"
        confirmLabel="Вийти"
        destructive
        description="Введені дані буде втрачено."
        loading={false}
        onCancel={() => setDiscardConfirmVisible(false)}
        onConfirm={discardDraft}
        title="Вийти без збереження?"
        visible={discardConfirmVisible}
      />
    </>
  );
}

function AdminCreateVehicleHeader({ onBack }: { onBack(): void }) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityLabel="Повернутися до списку бортів"
        accessibilityRole="button"
        hitSlop={6}
        onPress={onBack}
        style={({ pressed }) => [
          styles.headerButton,
          pressed && styles.pressed,
        ]}
      >
        <Text style={styles.backIcon}>‹</Text>
      </Pressable>
      <Text maxFontSizeMultiplier={1.15} style={styles.headerTitle}>
        Додати борт
      </Text>
      <View style={styles.headerSpacer} />
    </View>
  );
}

function AdminVehicleCapacityOption({
  isSelected,
  label,
  onPress,
}: {
  isSelected: boolean;
  label: string;
  onPress(): void;
  value: VehicleCapacity;
}) {
  return (
    <Pressable
      accessibilityLabel={`Обрати габарит ${label}`}
      accessibilityRole="radio"
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.capacityOption,
        isSelected && styles.capacityOptionSelected,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.radio, isSelected && styles.radioSelected]}>
        {isSelected ? <View style={styles.radioDot} /> : null}
      </View>
      <Text
        maxFontSizeMultiplier={1.15}
        style={[
          styles.capacityLabel,
          isSelected && styles.capacityLabelSelected,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function AdminCreateVehicleField({
  autoCapitalize,
  autoCorrect,
  error,
  inputRef,
  label,
  onChangeText,
  onSubmitEditing,
  placeholder,
  returnKeyType,
  value,
}: {
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean;
  error?: string;
  inputRef?: RefObject<TextInput | null>;
  label: string;
  onChangeText(value: string): void;
  onSubmitEditing?: () => void;
  placeholder: string;
  returnKeyType: 'done' | 'next';
  value: string;
}) {
  return (
    <View style={styles.field}>
      <Text maxFontSizeMultiplier={1.15} style={styles.fieldLabel}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        multiline={false}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmitEditing}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        ref={inputRef}
        returnKeyType={returnKeyType}
        style={[styles.input, error && styles.inputError]}
        value={value}
      />
      {error ? (
        <Text
          accessibilityRole="alert"
          maxFontSizeMultiplier={1.15}
          style={styles.fieldError}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  keyboardView: { flex: 1 },
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  headerSpacer: { width: 42 },
  backIcon: {
    marginTop: -2,
    color: colors.primary,
    fontSize: 32,
    fontWeight: '500',
    lineHeight: 34,
  },
  headerTitle: {
    flex: 1,
    color: colors.primary,
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 27,
    textAlign: 'center',
  },
  description: {
    marginTop: 14,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  formCard: {
    gap: 15,
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 16,
    ...shadows.card,
  },
  field: {
    gap: 7,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 17,
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  inputError: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSurface,
  },
  fieldError: {
    color: colors.dangerStrong,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  capacityOptions: {
    gap: 9,
  },
  capacityOption: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  capacityOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  radio: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.borderInteractive,
    borderRadius: 10,
  },
  radioSelected: {
    borderColor: colors.primary,
  },
  radioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  capacityLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 19,
  },
  capacityLabelSelected: {
    color: colors.primary,
    fontWeight: '800',
  },
  submitErrorCard: {
    gap: 10,
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 18,
    backgroundColor: colors.dangerSurface,
    padding: 14,
  },
  submitErrorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  retryButton: {
    alignSelf: 'flex-start',
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  retryButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  saveCard: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 20,
    backgroundColor: colors.surface,
    padding: 12,
    ...shadows.card,
  },
  pressed: { opacity: 0.78 },
});
