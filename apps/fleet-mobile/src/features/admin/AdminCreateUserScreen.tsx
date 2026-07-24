import * as Clipboard from 'expo-clipboard';
import { useMemo, useState } from 'react';
import {
  AccessibilityInfo,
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
import { DriverModal } from '@/features/driver/components/DriverModal';

import {
  type AdminCreatableRole,
  type AdminUserDetail,
  type AdminUsersService,
  adminUserRoleLabels,
} from './adminUsersModel';
import {
  type AdminCreateUserSuccess,
  useAdminCreateUser,
} from './useAdminCreateUser';
import { copyTemporaryPasswordToClipboard } from './adminClipboardModel';

interface AdminCreateUserScreenProps {
  bottomPadding: number;
  onBack(): void;
  onCreated(user: AdminUserDetail): void;
  service: AdminUsersService;
}

type PasswordCopyStatus = 'idle' | 'copied' | 'failed';

export function AdminCreateUserScreen({
  bottomPadding,
  onBack,
  onCreated,
  service,
}: AdminCreateUserScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    canSubmit,
    clearSuccess,
    fieldErrors,
    form,
    hasDraft,
    isCreating,
    roleOptions,
    setEmail,
    setFullName,
    setPhone,
    setRole,
    submit,
    submitError,
    success,
  } = useAdminCreateUser(service);
  const [discardConfirmVisible, setDiscardConfirmVisible] = useState(false);
  const [passwordCopyStatus, setPasswordCopyStatus] =
    useState<PasswordCopyStatus>('idle');
  const visibleFieldErrors = useMemo(() => {
    const errors = { ...fieldErrors };

    if (submitError?.field) {
      errors[submitError.field] = submitError.message;
    }

    return errors;
  }, [fieldErrors, submitError]);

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

  const createUser = async () => {
    await submit();
  };

  const copyTemporaryPassword = async () => {
    const result = await copyTemporaryPasswordToClipboard(
      success?.temporaryPassword,
      Clipboard.setStringAsync,
    );
    const message =
      result === 'copied'
        ? 'Пароль скопійовано'
        : 'Не вдалося скопіювати пароль';

    setPasswordCopyStatus(result === 'copied' ? 'copied' : 'failed');
    AccessibilityInfo.announceForAccessibility(message);
  };

  const completeCreate = () => {
    const createdUser = success?.user;

    setPasswordCopyStatus('idle');
    clearSuccess();

    if (createdUser) {
      onCreated(createdUser);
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
          <AdminCreateUserHeader onBack={requestBack} />

          <View style={styles.formCard}>
            <AdminCreateUserField
              autoCapitalize="words"
              error={visibleFieldErrors.fullName}
              label="Ім’я та прізвище"
              onChangeText={setFullName}
              placeholder="Ірина Бондаренко"
              returnKeyType="next"
              value={form.fullName}
            />

            <View style={styles.field}>
              <Text maxFontSizeMultiplier={1.15} style={styles.fieldLabel}>
                Роль
              </Text>
              <View style={styles.roleOptions}>
                {roleOptions.map((option) => (
                  <AdminCreateRoleOption
                    isSelected={form.role === option.value}
                    key={option.value}
                    label={option.label}
                    onPress={() => setRole(option.value)}
                    value={option.value}
                  />
                ))}
              </View>
              {visibleFieldErrors.role ? (
                <Text
                  accessibilityRole="alert"
                  maxFontSizeMultiplier={1.15}
                  style={styles.fieldError}
                >
                  {visibleFieldErrors.role}
                </Text>
              ) : null}
            </View>

            <AdminCreateUserField
              error={visibleFieldErrors.phone}
              keyboardType="phone-pad"
              label="Номер телефону"
              onChangeText={setPhone}
              placeholder="+380 67 555 24 10"
              returnKeyType="next"
              value={form.phone}
            />
            <AdminCreateUserField
              autoCapitalize="none"
              autoCorrect={false}
              error={visibleFieldErrors.email}
              keyboardType="email-address"
              label="Email"
              onChangeText={setEmail}
              placeholder="name@fleet.ua"
              returnKeyType="done"
              value={form.email}
            />

            {visibleFieldErrors.contact ? (
              <View accessibilityRole="alert" style={styles.contactError}>
                <Text style={styles.contactErrorText}>
                  {visibleFieldErrors.contact}
                </Text>
              </View>
            ) : null}

            <View style={styles.infoCard}>
              <Text maxFontSizeMultiplier={1.15} style={styles.infoText}>
                Після створення буде згенеровано тимчасовий пароль. Користувач
                повинен змінити його під час першого входу.
              </Text>
            </View>
          </View>

          {submitError && !submitError.field ? (
            <View accessibilityRole="alert" style={styles.submitErrorCard}>
              <Text style={styles.submitErrorText}>{submitError.message}</Text>
              {submitError.actionLabel ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void createUser()}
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
              accessibilityLabel="Створити користувача"
              disabled={!canSubmit}
              loading={isCreating}
              onPress={() => void createUser()}
            >
              {isCreating ? 'Створення…' : 'Створити користувача'}
            </ActionButton>
          </View>

          <Text style={styles.deliveryNote}>
            SMS або email із паролем не надсилаються автоматично.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <CreatedUserPasswordModal
        copyStatus={passwordCopyStatus}
        onClose={completeCreate}
        onCopy={() => void copyTemporaryPassword()}
        result={success}
      />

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

function AdminCreateUserHeader({ onBack }: { onBack(): void }) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityLabel="Повернутися до списку людей"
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
        Додати користувача
      </Text>
      <View style={styles.headerSpacer} />
    </View>
  );
}

function AdminCreateRoleOption({
  isSelected,
  label,
  onPress,
}: {
  isSelected: boolean;
  label: string;
  onPress(): void;
  value: AdminCreatableRole;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.roleOption,
        isSelected && styles.roleOptionSelected,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.radio, isSelected && styles.radioSelected]}>
        {isSelected ? <View style={styles.radioDot} /> : null}
      </View>
      <Text
        maxFontSizeMultiplier={1.15}
        style={[styles.roleLabel, isSelected && styles.roleLabelSelected]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function AdminCreateUserField({
  autoCapitalize,
  autoCorrect,
  error,
  keyboardType,
  label,
  onChangeText,
  placeholder,
  returnKeyType,
  value,
}: {
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean;
  error?: string;
  keyboardType?: 'default' | 'email-address' | 'phone-pad';
  label: string;
  onChangeText(value: string): void;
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
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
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

function CreatedUserPasswordModal({
  copyStatus,
  onClose,
  onCopy,
  result,
}: {
  copyStatus: PasswordCopyStatus;
  onClose(): void;
  onCopy(): void;
  result: AdminCreateUserSuccess | null;
}) {
  const copyMessage =
    copyStatus === 'copied'
      ? 'Пароль скопійовано'
      : copyStatus === 'failed'
        ? 'Не вдалося скопіювати пароль'
        : null;

  return (
    <DriverModal
      dismissible={false}
      footer={
        <View style={styles.modalFooter}>
          <ActionButton
            accessibilityLabel="Скопіювати тимчасовий пароль"
            onPress={onCopy}
            variant="secondary"
          >
            {copyStatus === 'copied'
              ? 'Пароль скопійовано'
              : 'Скопіювати пароль'}
          </ActionButton>
          <ActionButton onPress={onClose}>Готово</ActionButton>
        </View>
      }
      title="Користувача створено"
      visible={Boolean(result)}
    >
      {result ? (
        <View style={styles.passwordContent}>
          <Text style={styles.passwordIntro}>
            Пароль буде показано лише один раз. Передайте його користувачу
            безпечним способом.
          </Text>
          <InfoRow label="Користувач" value={result.user.fullName} />
          <InfoRow label="Роль" value={adminUserRoleLabels[result.user.role]} />
          <InfoRow label="Логін" value={result.loginLabel} />
          <View style={styles.passwordBox}>
            <Text style={styles.passwordLabel}>Тимчасовий пароль</Text>
            <Text selectable style={styles.passwordValue}>
              {result.temporaryPassword}
            </Text>
          </View>
          {copyMessage ? (
            <Text
              accessibilityRole={copyStatus === 'failed' ? 'alert' : undefined}
              style={[
                styles.copyFeedbackText,
                copyStatus === 'failed' && styles.copyFeedbackError,
              ]}
            >
              {copyMessage}
            </Text>
          ) : null}
        </View>
      ) : null}
    </DriverModal>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text maxFontSizeMultiplier={1.15} style={styles.infoRowLabel}>
        {label}
      </Text>
      <Text maxFontSizeMultiplier={1.15} style={styles.infoRowValue}>
        {value}
      </Text>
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
  formCard: {
    gap: 15,
    marginTop: 18,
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
  roleOptions: {
    gap: 9,
  },
  roleOption: {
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
  roleOptionSelected: {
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
  roleLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 19,
  },
  roleLabelSelected: {
    color: colors.primary,
    fontWeight: '800',
  },
  contactError: {
    borderWidth: 1,
    borderColor: colors.warningAccent,
    borderRadius: 16,
    backgroundColor: colors.warningSoft,
    padding: 11,
  },
  contactErrorText: {
    color: colors.warning,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  infoCard: {
    borderRadius: 16,
    backgroundColor: colors.primarySofter,
    padding: 12,
  },
  infoText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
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
  deliveryNote: {
    marginTop: 10,
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
    textAlign: 'center',
  },
  modalFooter: {
    gap: 10,
  },
  passwordContent: {
    gap: 12,
  },
  passwordIntro: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  infoRow: {
    gap: 3,
  },
  infoRowLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 16,
  },
  infoRowValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 20,
  },
  passwordBox: {
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    padding: 13,
  },
  passwordLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 16,
  },
  passwordValue: {
    marginTop: 4,
    color: colors.primary,
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 0.5,
    lineHeight: 25,
  },
  copyFeedbackText: {
    marginTop: -3,
    color: colors.success,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  copyFeedbackError: {
    color: colors.danger,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
});
