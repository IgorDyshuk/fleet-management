import type { ApiError } from '@project-fleet/api-client';
import type { UserRole } from '@project-fleet/shared';
import { useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import {
  formatUkrainianPhone,
  parseUkrainianPhoneInput,
} from '@/components/ukrainianPhone';
import { colors, shadows } from '@/constants/theme';
import { AuthTextField } from '@/features/auth/components/AuthTextField';
import { ProjectFleetBrand } from '@/features/auth/components/ProjectFleetBrand';
import { useAuth } from '@/state/AuthProvider';
import { useAppServices } from '@/state/AppServicesProvider';

const roleLabels: Record<UserRole, string> = {
  driver: 'Водій',
  logist: 'Логіст',
  admin: 'Адміністратор',
  dispatcher: 'Диспетчер',
};

const getLoginErrorMessage = (error: ApiError | null) => {
  if (!error) {
    return null;
  }

  if (error.code === 'USER_DELETED') {
    return 'Обліковий запис видалено адміністратором.';
  }

  if (error.code === 'INVALID_CREDENTIALS') {
    return 'Не вдалося увійти. Перевірте логін і пароль.';
  }

  if (error.code === 'USER_INACTIVE') {
    return 'Обліковий запис недоступний. Зверніться до адміністратора.';
  }

  if (error.kind === 'unauthorized' || error.kind === 'forbidden') {
    return 'Не вдалося увійти. Перевірте логін і пароль.';
  }

  if (error.kind === 'rate_limit') {
    return 'Забагато спроб входу. Спробуйте трохи пізніше.';
  }

  if (error.kind === 'network') {
    return 'Немає зв’язку із сервером. Перевірте інтернет і спробуйте ще раз.';
  }

  if (error.kind === 'timeout') {
    return 'Сервер не відповідає. Спробуйте ще раз.';
  }

  if (error.kind === 'server') {
    return 'Сервер тимчасово недоступний. Спробуйте пізніше.';
  }

  if (
    error.kind === 'invalid_response' ||
    error.code.startsWith('SECURE_STORAGE_')
  ) {
    return 'Не вдалося безпечно завершити вхід. Спробуйте ще раз.';
  }

  return 'Не вдалося виконати вхід. Спробуйте ще раз.';
};

export default function LoginScreen() {
  const { config } = useAppServices();
  const {
    clearError,
    demoAccounts,
    error,
    isBusy,
    resetDemoScenario,
    signIn,
  } = useAuth();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const errorMessage = getLoginErrorMessage(error);
  const canSubmit = login.trim().length > 0 && password.length > 0 && !isBusy;

  const updateLogin = (value: string) => {
    if (error) {
      clearError();
    }

    const parsed = parseUkrainianPhoneInput(value);
    const isPhoneCandidate = /^[+\d]/.test(value.trim());

    if (parsed.error === 'overflow' && isPhoneCandidate) {
      return;
    }

    if (!parsed.error && isPhoneCandidate) {
      setLogin(parsed.canonicalValue);
      return;
    }

    if (
      parsed.error &&
      /^\+38/.test(value.trim()) &&
      /[A-Za-zА-Яа-я]/.test(value)
    ) {
      setLogin(value.trim().replace(/^\+38\s*/, ''));
      return;
    }

    // The field is intentionally hybrid: bootstrap/service logins such as
    // `admin.fleet` must remain ordinary text while phone logins use the
    // shared Ukrainian formatter and canonical value.
    setLogin(value);
  };

  const updatePassword = (value: string) => {
    if (error) {
      clearError();
    }
    setPassword(value);
  };

  const submit = async () => {
    if (!canSubmit) {
      return;
    }

    Keyboard.dismiss();
    await signIn(login, password);
  };

  const fillDemoCredentials = (nextLogin: string, nextPassword: string) => {
    clearError();
    setLogin(nextLogin);
    setPassword(nextPassword);
  };

  const loginDisplayValue = parseUkrainianPhoneInput(login).error
    ? login
    : formatUkrainianPhone(login);

  return (
    <SafeAreaView
      testID={`login-${config.apiMode}`}
      edges={['top', 'bottom']}
      style={styles.safeArea}
    >
      <KeyboardAvoidingView
        testID={config.apiMode === 'shared_mock' && config.apiBaseUrl === 'http://127.0.0.1:4011'
          ? 'native-e2e-isolated-backend'
          : undefined}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <ProjectFleetBrand subtitle="Увійдіть до робочого кабінету" />

          <View style={styles.formCard}>
            <AuthTextField
              testID="login-username"
              autoCapitalize="none"
              autoComplete="username"
              autoCorrect={false}
              editable={!isBusy}
              error={Boolean(errorMessage)}
              label="Телефон або службовий логін"
              onChangeText={updateLogin}
              placeholder="+380… або admin.fleet"
              returnKeyType="next"
              textContentType="username"
              value={loginDisplayValue}
            />
            <AuthTextField
              testID="login-password"
              autoCapitalize="none"
              autoComplete="current-password"
              editable={!isBusy}
              error={Boolean(errorMessage)}
              label="Пароль"
              onChangeText={updatePassword}
              onSubmitEditing={() => void submit()}
              password
              placeholder="Введіть пароль"
              returnKeyType="go"
              textContentType="password"
              value={password}
            />

            {errorMessage ? (
              <View accessibilityLiveRegion="polite" style={styles.errorBox}>
                <Text style={styles.errorText}>
                  {errorMessage}
                  {error?.requestId ? ` Код звернення: ${error.requestId}` : ''}
                </Text>
              </View>
            ) : null}

            <ActionButton
              accessibilityLabel="Увійти до застосунку"
              disabled={!canSubmit}
              loading={isBusy}
              onPress={() => void submit()}
            >
              Увійти
            </ActionButton>

            <Text style={styles.helpText}>
              Немає самостійної реєстрації. Обліковий запис створює, а пароль
              скидає адміністратор.
            </Text>
          </View>

          {__DEV__ && demoAccounts.length > 0 ? (
            <View style={styles.demoSection}>
              <Text style={styles.demoTitle}>DEV • тестові облікові записи</Text>
              <Text style={styles.demoHint}>
                Натисніть на обліковий запис, щоб заповнити форму.
              </Text>
              <View style={styles.demoList}>
                {demoAccounts.map((account) => (
                  <Pressable
                    accessibilityRole="button"
                    key={account.userId}
                    onPress={() =>
                      fillDemoCredentials(account.login, account.password)
                    }
                    style={({ pressed }) => [
                      styles.demoAccount,
                      pressed && styles.demoAccountPressed,
                    ]}
                  >
                    <View style={styles.demoHeader}>
                      <Text style={styles.demoRole}>{roleLabels[account.role]}</Text>
                      {account.mustChangePassword ? (
                        <Text style={styles.temporaryBadge}>ПЕРШИЙ ВХІД</Text>
                      ) : null}
                    </View>
                    <Text style={styles.demoName}>{account.fullName}</Text>
                    <Text selectable style={styles.demoCredentials}>
                      {account.login} · {account.password}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Pressable
                accessibilityLabel="Скинути demo-сценарій першого входу"
                accessibilityRole="button"
                disabled={isBusy}
                onPress={() => void resetDemoScenario()}
                style={({ pressed }) => [
                  styles.demoReset,
                  pressed && !isBusy && styles.demoResetPressed,
                  isBusy && styles.demoResetDisabled,
                ]}
              >
                <Text style={styles.demoResetText}>
                  Скинути demo-сценарій першого входу
                </Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
    // The login group is optically centred a little above the screen midpoint,
    // leaving calmer space below the form on taller devices.
    transform: [{ translateY: -28 }],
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
  noticeBox: {
    borderWidth: 1,
    borderColor: colors.warningAccent,
    borderRadius: 13,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  noticeText: {
    color: colors.warning,
    fontSize: 13,
    lineHeight: 19,
  },
  helpText: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  demoSection: {
    marginTop: 24,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    padding: 16,
  },
  demoTitle: {
    color: colors.primaryText,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  demoHint: {
    marginTop: 5,
    color: colors.textMuted,
    fontSize: 12,
  },
  demoList: {
    marginTop: 12,
    gap: 9,
  },
  demoAccount: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 13,
    backgroundColor: colors.surface,
    padding: 12,
  },
  demoAccountPressed: {
    opacity: 0.68,
  },
  demoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  demoRole: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
  },
  temporaryBadge: {
    color: colors.warning,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  demoName: {
    marginTop: 4,
    color: colors.textSecondary,
    fontSize: 12,
  },
  demoCredentials: {
    marginTop: 5,
    color: colors.primaryText,
    fontSize: 11,
    lineHeight: 16,
  },
  demoReset: {
    alignItems: 'center',
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  demoResetPressed: {
    opacity: 0.7,
  },
  demoResetDisabled: {
    opacity: 0.45,
  },
  demoResetText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
});
