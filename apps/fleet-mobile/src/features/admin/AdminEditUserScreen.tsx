import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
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
  type AdminUserDetail,
  type AdminUsersService,
  adminUserRoleLabels,
  getAdminUserInitials,
} from './adminUsersModel';
import { useAdminEditUser } from './useAdminEditUser';

interface AdminEditUserScreenProps {
  bottomPadding: number;
  userId: string;
  onBack(): void;
  onSaved(user: AdminUserDetail): void;
  service: AdminUsersService;
}

export function AdminEditUserScreen({
  bottomPadding,
  onBack,
  onSaved,
  service,
  userId,
}: AdminEditUserScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    canSubmit,
    fieldErrors,
    form,
    hasChanges,
    isSaving,
    refresh,
    setEmail,
    setFullName,
    setPhone,
    status,
    submit,
    submitError,
    user,
  } = useAdminEditUser(userId, service);
  const [discardConfirmVisible, setDiscardConfirmVisible] = useState(false);

  const isLoading = status === 'loading' && !user;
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
    const updatedUser = await submit();

    if (updatedUser) {
      onSaved(updatedUser);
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
          <AdminEditUserHeader onBack={requestBack} />

          {isLoading ? (
            <AdminEditUserStateCard title="Завантажуємо користувача">
              <ActivityIndicator color={colors.primary} />
            </AdminEditUserStateCard>
          ) : null}

          {isUnavailable ? (
            <AdminEditUserStateCard
              actionLabel={status === 'error' ? 'Спробувати ще раз' : 'Назад'}
              onAction={status === 'error' ? () => void refresh() : onBack}
              title={
                status === 'error'
                  ? 'Не вдалося завантажити дані'
                  : 'Користувача не знайдено'
              }
            >
              <Text style={styles.stateDescription}>
                {status === 'error'
                  ? 'Перевірте підключення і повторіть спробу.'
                  : 'Працівник міг бути недоступний або роль не підтримується.'}
              </Text>
            </AdminEditUserStateCard>
          ) : null}

          {user && !isUnavailable ? (
            <>
              <AdminEditUserProfile user={user} />

              <View style={styles.formCard}>
                <AdminEditUserField
                  error={visibleFieldErrors.fullName}
                  label="Ім’я та прізвище"
                  onChangeText={setFullName}
                  placeholder="Ірина Бондаренко"
                  returnKeyType="next"
                  value={form.fullName}
                />
                <AdminEditUserField
                  error={visibleFieldErrors.phone}
                  keyboardType="phone-pad"
                  label="Номер телефону"
                  onChangeText={setPhone}
                  placeholder="+380 67 555 24 10"
                  returnKeyType="next"
                  value={form.phone}
                />
                <AdminEditUserField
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
              </View>

              {submitError && !submitError.field ? (
                <View accessibilityRole="alert" style={styles.submitErrorCard}>
                  <Text style={styles.submitErrorText}>{submitError.message}</Text>
                  {submitError.actionLabel ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void refresh()}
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
                  accessibilityLabel="Зберегти зміни користувача"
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

function AdminEditUserHeader({ onBack }: { onBack(): void }) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityLabel="Повернутися до користувача"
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
        Редагувати дані
      </Text>
      <View style={styles.headerSpacer} />
    </View>
  );
}

function AdminEditUserProfile({ user }: { user: AdminUserDetail }) {
  const [hasImageError, setHasImageError] = useState(false);
  const imageUrl = user.avatarUrl && !hasImageError ? user.avatarUrl : null;

  return (
    <View style={styles.profileCard}>
      <View style={styles.avatar}>
        {imageUrl ? (
          <Image
            accessibilityIgnoresInvertColors
            onError={() => setHasImageError(true)}
            source={{ uri: imageUrl }}
            style={styles.avatarImage}
          />
        ) : (
          <Text maxFontSizeMultiplier={1.1} style={styles.avatarInitials}>
            {getAdminUserInitials(user.fullName)}
          </Text>
        )}
      </View>
      <View style={styles.profileCopy}>
        <Text
          maxFontSizeMultiplier={1.15}
          numberOfLines={2}
          style={styles.profileName}
        >
          {user.fullName}
        </Text>
        <Text maxFontSizeMultiplier={1.15} style={styles.profileRole}>
          {adminUserRoleLabels[user.role]}
        </Text>
      </View>
    </View>
  );
}

function AdminEditUserField({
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

function AdminEditUserStateCard({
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
  profileCard: {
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
  avatar: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
  },
  profileCopy: {
    flex: 1,
    minWidth: 0,
  },
  profileName: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 22,
  },
  profileRole: {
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
