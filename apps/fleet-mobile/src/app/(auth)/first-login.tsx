import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAuthUserDisplayName } from '@project-fleet/shared';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import { AuthTextField } from '@/features/auth/components/AuthTextField';
import { ProjectFleetBrand } from '@/features/auth/components/ProjectFleetBrand';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  validateNewPassword,
} from '@/features/auth/passwordPolicy';
import { getAuthenticatedRoute } from '@/navigation/authRoutes';
import { useAuth } from '@/state/AuthProvider';

const tokenErrorCodes = new Set([
  'PASSWORD_CHANGE_TOKEN_EXPIRED',
  'PASSWORD_CHANGE_TOKEN_INVALID',
  'FIRST_LOGIN_REAUTHENTICATION_REQUIRED',
]);

const getFirstLoginErrorMessage = (error: ReturnType<typeof useAuth>['error']) => {
  if (!error) {
    return null;
  }

  if (tokenErrorCodes.has(error.code)) {
    return 'Термін дії тимчасового входу завершився. Увійдіть ще раз.';
  }
  if (error.code === 'USER_INACTIVE') {
    return 'Обліковий запис недоступний. Зверніться до адміністратора.';
  }
  if (error.code === 'PASSWORD_POLICY_VIOLATION') {
    return 'Новий пароль не відповідає вимогам сервера.';
  }
  if (error.kind === 'rate_limit') {
    return 'Забагато спроб. Спробуйте трохи пізніше.';
  }
  if (error.kind === 'network') {
    return 'Немає зв’язку із сервером. Спробуйте ще раз.';
  }
  if (error.kind === 'timeout') {
    return 'Сервер не відповідає. Спробуйте ще раз.';
  }
  if (error.kind === 'server') {
    return 'Сервер тимчасово недоступний. Спробуйте пізніше.';
  }

  return 'Не вдалося зберегти пароль. Спробуйте ще раз.';
};

export default function FirstLoginScreen() {
  const {
    clearError,
    completeFirstLogin,
    error,
    isBusy,
    returnToLogin,
    state,
  } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [expiredChallenge, setExpiredChallenge] = useState<string | null>(null);
  const validation = useMemo(
    () => validateNewPassword(password, confirmation),
    [confirmation, password],
  );

  const expiresAt =
    state.status === 'password_change_required' ? state.expiresAt : null;
  const expired = Boolean(expiresAt && expiredChallenge === expiresAt);

  useEffect(() => {
    if (!expiresAt) {
      return;
    }

    const expiresInMs = new Date(expiresAt).getTime() - Date.now();
    const timeout = setTimeout(
      () => setExpiredChallenge(expiresAt),
      Math.max(0, expiresInMs),
    );
    return () => clearTimeout(timeout);
  }, [expiresAt]);

  if (state.status !== 'password_change_required') {
    return <AuthLoadingScreen />;
  }

  const tokenInvalid = expired || Boolean(error && tokenErrorCodes.has(error.code));
  const errorMessage = tokenInvalid
    ? 'Термін дії тимчасового входу завершився. Увійдіть ще раз.'
    : getFirstLoginErrorMessage(error);

  const updatePassword = (value: string) => {
    if (error) {
      clearError();
    }
    setPassword(value);
  };

  const updateConfirmation = (value: string) => {
    if (error) {
      clearError();
    }
    setConfirmation(value);
  };

  const submit = async () => {
    if (!validation.isValid || tokenInvalid || isBusy) {
      return;
    }

    const user = await completeFirstLogin(password);
    if (user) {
      setPassword('');
      setConfirmation('');
      router.replace(getAuthenticatedRoute(user.role));
    }
  };

  const backToLogin = async () => {
    setPassword('');
    setConfirmation('');
    await returnToLogin();
    router.replace('/(auth)/login');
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
          <ProjectFleetBrand subtitle="Створіть постійний пароль для першого входу" />

          <View style={styles.formCard}>
            <View style={styles.userBlock}>
              <Text style={styles.userLabel}>Користувач</Text>
              <Text style={styles.userName}>
                {getAuthUserDisplayName(state.user)}
              </Text>
            </View>

            <AuthTextField
              autoCapitalize="none"
              autoComplete="new-password"
              editable={!isBusy && !tokenInvalid}
              error={Boolean(errorMessage) && !tokenInvalid}
              label="Новий пароль"
              maxLength={MAX_PASSWORD_LENGTH}
              onChangeText={updatePassword}
              password
              placeholder="Не менше 12 символів"
              textContentType="newPassword"
              value={password}
            />
            <AuthTextField
              autoCapitalize="none"
              autoComplete="new-password"
              editable={!isBusy && !tokenInvalid}
              error={confirmation.length > 0 && !validation.passwordsMatch}
              label="Підтвердження пароля"
              maxLength={MAX_PASSWORD_LENGTH}
              onChangeText={updateConfirmation}
              onSubmitEditing={() => void submit()}
              password
              placeholder="Повторіть новий пароль"
              returnKeyType="done"
              textContentType="newPassword"
              value={confirmation}
            />

            <View style={styles.requirements}>
              <Text style={styles.requirementsTitle}>Вимоги до пароля</Text>
              <Requirement
                complete={validation.hasMinimumLength}
                label={`Щонайменше ${MIN_PASSWORD_LENGTH} символів`}
              />
              <Requirement
                complete={validation.hasMaximumLength}
                label={`Не більше ${MAX_PASSWORD_LENGTH} символів`}
              />
              <Requirement
                complete={validation.passwordsMatch}
                label="Паролі збігаються"
              />
            </View>

            {errorMessage ? (
              <View accessibilityLiveRegion="polite" style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            {tokenInvalid ? (
              <ActionButton onPress={() => void backToLogin()} variant="secondary">
                Повернутися до входу
              </ActionButton>
            ) : (
              <ActionButton
                disabled={!validation.isValid}
                loading={isBusy}
                onPress={() => void submit()}
              >
                Зберегти пароль
              </ActionButton>
            )}

            {!tokenInvalid ? (
              <ActionButton onPress={() => void backToLogin()} variant="secondary">
                Повернутися до входу
              </ActionButton>
            ) : null}

            <Text style={styles.securityNote}>
              До завершення цього кроку робочі екрани застосунку недоступні.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Requirement({ complete, label }: { complete: boolean; label: string }) {
  return (
    <View style={styles.requirementRow}>
      <Text style={[styles.requirementMark, complete && styles.requirementComplete]}>
        {complete ? '✓' : '○'}
      </Text>
      <Text style={[styles.requirementText, complete && styles.requirementComplete]}>
        {label}
      </Text>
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
  userBlock: {
    borderRadius: 14,
    backgroundColor: colors.primarySofter,
    padding: 14,
  },
  userLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  userName: {
    marginTop: 4,
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
  },
  requirements: {
    gap: 7,
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
    padding: 14,
  },
  requirementsTitle: {
    marginBottom: 2,
    color: colors.text,
    fontSize: 12,
    fontWeight: '800',
  },
  requirementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  requirementMark: {
    width: 18,
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '800',
  },
  requirementText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  requirementComplete: {
    color: colors.success,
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
  securityNote: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
});
