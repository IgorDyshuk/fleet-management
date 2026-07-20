import type { ApiError } from '@project-fleet/api-client';
import type { UserRole } from '@project-fleet/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import {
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
import { colors, shadows } from '@/constants/theme';
import { AuthTextField } from '@/features/auth/components/AuthTextField';
import { ProjectFleetBrand } from '@/features/auth/components/ProjectFleetBrand';
import { getAuthenticatedRoute } from '@/navigation/authRoutes';
import { useAuth } from '@/state/AuthProvider';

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

  if (error.code === 'INVALID_CREDENTIALS') {
    return 'Не вдалося увійти. Перевірте логін і пароль.';
  }

  if (error.code === 'USER_INACTIVE') {
    return 'Обліковий запис недоступний. Зверніться до адміністратора.';
  }

  if (error.kind === 'network' || error.kind === 'timeout') {
    return 'Немає зв’язку із сервером. Перевірте інтернет і спробуйте ще раз.';
  }

  return error.message;
};

export default function LoginScreen() {
  const {
    clearError,
    demoAccounts,
    error,
    isBusy,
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

    const result = await signIn(login.trim(), password);
    if (!result) {
      return;
    }

    router.replace(
      result.status === 'password_change_required'
        ? '/(auth)/first-login'
        : getAuthenticatedRoute(result.user.role),
    );
  };

  const fillDemoCredentials = (nextLogin: string, nextPassword: string) => {
    clearError();
    setLogin(nextLogin);
    setPassword(nextPassword);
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
          <ProjectFleetBrand subtitle="Увійдіть до робочого кабінету" />

          <View style={styles.formCard}>
            <AuthTextField
              autoCapitalize="none"
              autoComplete="username"
              autoCorrect={false}
              editable={!isBusy}
              error={Boolean(errorMessage)}
              label="Телефон або email"
              onChangeText={updateLogin}
              placeholder="+380… або name@example.com"
              returnKeyType="next"
              textContentType="username"
              value={login}
            />
            <AuthTextField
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
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <ActionButton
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
});
