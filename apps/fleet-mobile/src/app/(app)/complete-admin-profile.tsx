import type { ApiError } from '@project-fleet/api-client';
import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import {
  type AdminProfileField,
  type AdminProfileFieldErrors,
  type AdminProfileFormValues,
  getAdminProfileInitialValues,
  isOnboardingAuthUser,
  validateAdminProfileForm,
} from '@/features/auth/adminProfileCompletion';
import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import { AuthTextField } from '@/features/auth/components/AuthTextField';
import { ProjectFleetBrand } from '@/features/auth/components/ProjectFleetBrand';
import { useAuth } from '@/state/AuthProvider';

const getAdminProfileErrorMessage = (error: ApiError | null) => {
  if (!error) {
    return null;
  }

  if (error.kind === 'network') {
    return 'Немає зв’язку із сервером. Спробуйте ще раз.';
  }

  if (error.kind === 'timeout') {
    return 'Сервер не відповідає. Спробуйте ще раз.';
  }

  return 'Не вдалося завершити налаштування профілю. Спробуйте ще раз.';
};

export default function CompleteAdminProfileScreen() {
  const {
    clearError,
    completeProfile,
    currentUser,
    error,
    isBusy,
    state,
  } = useAuth();
  const [form, setForm] = useState<AdminProfileFormValues>(() =>
    getAdminProfileInitialValues(currentUser),
  );
  const [fieldErrors, setFieldErrors] = useState<AdminProfileFieldErrors>({});
  const errorMessage = getAdminProfileErrorMessage(error);

  if (
    state.status !== 'authenticated' ||
    currentUser?.role !== 'admin' ||
    !isOnboardingAuthUser(currentUser) ||
    currentUser.profileCompleted
  ) {
    return <AuthLoadingScreen />;
  }

  const updateField = (field: AdminProfileField, value: string) => {
    if (error) {
      clearError();
    }
    if (fieldErrors[field]) {
      setFieldErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
    setForm((current) => ({ ...current, [field]: value }));
  };

  const submit = async () => {
    if (isBusy) {
      return;
    }

    const validation = validateAdminProfileForm(form);
    if (!validation.isValid) {
      setFieldErrors(validation.errors);
      return;
    }

    Keyboard.dismiss();
    const user = await completeProfile(validation.input);
    if (user) {
      setFieldErrors({});
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <ProjectFleetBrand subtitle="Налаштування адміністратора" />

          <View style={styles.formCard}>
            <View style={styles.header}>
              <Text style={styles.title}>Завершення профілю</Text>
              <Text style={styles.description}>
                Додайте особисті дані, щоб завершити налаштування облікового
                запису адміністратора.
              </Text>
            </View>

            <FieldWithError message={fieldErrors.firstName}>
              <AuthTextField
                accessibilityLabel="Ім’я"
                autoCapitalize="words"
                autoComplete="given-name"
                editable={!isBusy}
                error={Boolean(fieldErrors.firstName)}
                label="Ім’я"
                onChangeText={(value) => updateField('firstName', value)}
                placeholder="Введіть ім’я"
                returnKeyType="next"
                textContentType="givenName"
                value={form.firstName}
              />
            </FieldWithError>

            <FieldWithError message={fieldErrors.lastName}>
              <AuthTextField
                accessibilityLabel="Прізвище"
                autoCapitalize="words"
                autoComplete="family-name"
                editable={!isBusy}
                error={Boolean(fieldErrors.lastName)}
                label="Прізвище"
                onChangeText={(value) => updateField('lastName', value)}
                placeholder="Введіть прізвище"
                returnKeyType="next"
                textContentType="familyName"
                value={form.lastName}
              />
            </FieldWithError>

            <FieldWithError message={fieldErrors.phone}>
              <AuthTextField
                accessibilityLabel="Номер телефону"
                autoCapitalize="none"
                autoComplete="tel"
                autoCorrect={false}
                editable={!isBusy}
                error={Boolean(fieldErrors.phone)}
                keyboardType="default"
                label="Номер телефону"
                onChangeText={(value) => updateField('phone', value)}
                placeholder="+380671234567"
                returnKeyType="next"
                textContentType="telephoneNumber"
                value={form.phone}
              />
            </FieldWithError>

            <FieldWithError message={fieldErrors.email}>
              <AuthTextField
                accessibilityLabel="Email — необов’язково"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                editable={!isBusy}
                error={Boolean(fieldErrors.email)}
                keyboardType="email-address"
                label="Email — необов’язково"
                onChangeText={(value) => updateField('email', value)}
                onSubmitEditing={() => void submit()}
                placeholder="name@example.com"
                returnKeyType="done"
                textContentType="emailAddress"
                value={form.email}
              />
            </FieldWithError>

            {errorMessage ? (
              <View accessibilityLiveRegion="polite" style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <ActionButton
              accessibilityLabel="Завершити налаштування профілю адміністратора"
              disabled={isBusy}
              loading={isBusy}
              onPress={() => void submit()}
            >
              Завершити налаштування
            </ActionButton>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function FieldWithError({
  children,
  message,
}: {
  children: ReactNode;
  message?: string;
}) {
  return (
    <View style={styles.fieldBlock}>
      {children}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={styles.fieldError}>
          {message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  keyboardView: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  formCard: {
    marginTop: 28,
    gap: 17,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 20,
    ...shadows.card,
  },
  header: {
    gap: 7,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '800',
  },
  description: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
  },
  fieldBlock: {
    gap: 7,
  },
  fieldError: {
    color: colors.dangerStrong,
    fontSize: 12,
    lineHeight: 17,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 13,
    backgroundColor: colors.dangerSurface,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  errorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    lineHeight: 19,
  },
});
