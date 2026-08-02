import { SymbolView } from 'expo-symbols';
import {
  type ReactNode,
  type RefObject,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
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
  type VehicleDto,
} from './adminVehiclesModel';
import { getVehicleServiceClassLabel } from './AdminVehicleCard';
import { useAdminEditVehicle } from './useAdminEditVehicle';

interface AdminEditVehicleScreenProps {
  bottomPadding: number;
  onBack(): void;
  onSaved(vehicle: VehicleDto): void;
  service: AdminVehiclesService;
  vehicleId: string;
}

export function AdminEditVehicleScreen({
  bottomPadding,
  onBack,
  onSaved,
  service,
  vehicleId,
}: AdminEditVehicleScreenProps) {
  const insets = useSafeAreaInsets();
  const nameRef = useRef<TextInput>(null);
  const registrationNumberRef = useRef<TextInput>(null);
  const {
    canSubmit,
    fieldErrors,
    form,
    hasChanges,
    isSaving,
    refresh,
    serviceClassOptions,
    setName,
    setRegistrationNumber,
    setServiceClass,
    status,
    submit,
    submitError,
    vehicle,
  } = useAdminEditVehicle(vehicleId, service);
  const [discardConfirmVisible, setDiscardConfirmVisible] = useState(false);

  const isLoading = status === 'loading' && !vehicle;
  const isRefreshing = status === 'refreshing';
  const isUnavailable = status === 'error' || status === 'not_found';
  const visibleFieldErrors = useMemo(() => {
    const errors = { ...fieldErrors };

    if (submitError?.field) {
      errors[submitError.field] = submitError.message;
    }

    return errors;
  }, [fieldErrors, submitError]);

  const requestBack = () => {
    if (hasChanges && !isSaving) {
      setDiscardConfirmVisible(true);
      return;
    }

    onBack();
  };

  const discardChanges = () => {
    setDiscardConfirmVisible(false);
    onBack();
  };

  const saveChanges = async () => {
    const updatedVehicle = await submit();

    if (updatedVehicle) {
      onSaved(updatedVehicle);
      return;
    }

    if (visibleFieldErrors.name) {
      nameRef.current?.focus();
      return;
    }

    if (visibleFieldErrors.registrationNumber) {
      registrationNumberRef.current?.focus();
    }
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
          <AdminEditVehicleHeader onBack={requestBack} />

          {isLoading ? (
            <AdminEditVehicleStateCard title="Завантажуємо борт">
              <ActivityIndicator color={colors.primary} />
            </AdminEditVehicleStateCard>
          ) : null}

          {isUnavailable ? (
            <AdminEditVehicleStateCard
              actionLabel={status === 'error' ? 'Спробувати ще раз' : 'Назад'}
              onAction={status === 'error' ? () => void refresh() : onBack}
              title={
                status === 'error'
                  ? 'Не вдалося завантажити дані'
                  : 'Борт не знайдено'
              }
            >
              <Text style={styles.stateDescription}>
                {status === 'error'
                  ? 'Перевірте підключення і повторіть спробу.'
                  : 'Можливо, його було видалено або дані змінилися.'}
              </Text>
            </AdminEditVehicleStateCard>
          ) : null}

          {vehicle && !isUnavailable ? (
            <>
              <AdminEditVehicleSummary vehicle={vehicle} />

              <View style={styles.formCard}>
                <AdminEditVehicleField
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

                <AdminEditVehicleField
                  autoCapitalize="characters"
                  autoCorrect={false}
                  error={visibleFieldErrors.registrationNumber}
                  inputRef={registrationNumberRef}
                  label="Державний номер"
                  maxLength={24}
                  onChangeText={setRegistrationNumber}
                  placeholder="AA 1234 PF"
                  returnKeyType="done"
                  value={form.registrationNumber}
                />

                <View style={styles.field}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.fieldLabel}>
                    Клас борта
                  </Text>
                  <View
                    accessibilityRole="radiogroup"
                    style={styles.serviceClassOptions}
                  >
                    {serviceClassOptions.map((option) => (
                      <AdminVehicleServiceClassOption
                        isSelected={form.serviceClass === option.value}
                        key={option.value}
                        label={option.label}
                        onPress={() => setServiceClass(option.value)}
                      />
                    ))}
                  </View>
                  {visibleFieldErrors.serviceClass ? (
                    <Text
                      accessibilityRole="alert"
                      maxFontSizeMultiplier={1.15}
                      style={styles.fieldError}
                    >
                      {visibleFieldErrors.serviceClass}
                    </Text>
                  ) : null}
                </View>
              </View>

              {submitError && !submitError.field ? (
                <View accessibilityRole="alert" style={styles.submitErrorCard}>
                  <Text style={styles.submitErrorText}>
                    {submitError.message}
                  </Text>
                  {submitError.actionLabel ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        submitError.type === 'version_conflict'
                          ? void refresh()
                          : void saveChanges()
                      }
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
                  accessibilityLabel="Зберегти зміни борта"
                  disabled={!canSubmit}
                  loading={isSaving || isRefreshing}
                  onPress={() => void saveChanges()}
                >
                  {isSaving ? 'Збереження…' : 'Зберегти зміни'}
                </ActionButton>
              </View>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        cancelLabel="Продовжити редагування"
        confirmLabel="Вийти"
        destructive
        description="Внесені зміни буде втрачено."
        loading={false}
        onCancel={() => setDiscardConfirmVisible(false)}
        onConfirm={discardChanges}
        title="Вийти без збереження?"
        visible={discardConfirmVisible}
      />
    </>
  );
}

function AdminEditVehicleHeader({ onBack }: { onBack(): void }) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityLabel="Повернутися до борта"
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
        Редагувати борт
      </Text>
      <View style={styles.headerSpacer} />
    </View>
  );
}

function AdminEditVehicleSummary({ vehicle }: { vehicle: VehicleDto }) {
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryIcon}>
        <SymbolView
          fallback={<Text style={styles.summaryIconFallback}>▣</Text>}
          name={{ ios: 'car', android: 'directions_car', web: 'directions_car' }}
          size={26}
          tintColor={colors.primary}
        />
      </View>
      <View style={styles.summaryCopy}>
        <Text
          maxFontSizeMultiplier={1.15}
          numberOfLines={1}
          style={styles.summaryTitle}
        >
          {vehicle.registrationNumber}
        </Text>
        <Text
          maxFontSizeMultiplier={1.15}
          numberOfLines={2}
          style={styles.summarySubtitle}
        >
          {vehicle.name} · {getVehicleServiceClassLabel(vehicle.serviceClass)}
        </Text>
      </View>
    </View>
  );
}

function AdminEditVehicleField({
  autoCapitalize,
  autoCorrect,
  error,
  inputRef,
  label,
  maxLength,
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
  maxLength?: number;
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
        maxLength={maxLength}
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

function AdminVehicleServiceClassOption({
  isSelected,
  label,
  onPress,
}: {
  isSelected: boolean;
  label: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityLabel={`Обрати клас борта ${label}`}
      accessibilityRole="radio"
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.serviceClassOption,
        isSelected && styles.serviceClassOptionSelected,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.radio, isSelected && styles.radioSelected]}>
        {isSelected ? <View style={styles.radioDot} /> : null}
      </View>
      <Text
        maxFontSizeMultiplier={1.15}
        style={[
          styles.serviceClassLabel,
          isSelected && styles.serviceClassLabelSelected,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function AdminEditVehicleStateCard({
  actionLabel,
  children,
  onAction,
  title,
}: {
  actionLabel?: string;
  children: ReactNode;
  onAction?: () => void;
  title: string;
}) {
  return (
    <View style={styles.stateCard}>
      <Text maxFontSizeMultiplier={1.15} style={styles.stateTitle}>
        {title}
      </Text>
      {children}
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => [
            styles.stateAction,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.stateActionText}>{actionLabel}</Text>
        </Pressable>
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
  summaryCard: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 18,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 14,
    ...shadows.card,
  },
  summaryIcon: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
  },
  summaryIconFallback: {
    color: colors.primary,
    fontSize: 22,
    fontWeight: '800',
  },
  summaryCopy: {
    flex: 1,
    minWidth: 0,
  },
  summaryTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 22,
  },
  summarySubtitle: {
    marginTop: 4,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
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
  serviceClassOptions: {
    gap: 9,
  },
  serviceClassOption: {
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
  serviceClassOptionSelected: {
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
  serviceClassLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 19,
  },
  serviceClassLabelSelected: {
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
    marginTop: 16,
  },
  stateCard: {
    gap: 12,
    marginTop: 18,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 18,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 22,
  },
  stateDescription: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  stateAction: {
    alignSelf: 'flex-start',
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stateActionText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
});
