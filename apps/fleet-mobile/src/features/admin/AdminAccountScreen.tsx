import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WorkspaceAccountPage } from '@/components/WorkspaceAccountPage';
import { colors } from '@/constants/theme';
import { ConfirmModal } from '@/features/driver/components/ConfirmModal';
import { useAuth } from '@/state/AuthProvider';

export function AdminAccountScreen() {
  const {
    clearError,
    currentUser,
    error: authError,
    isBusy,
    signOut,
  } = useAuth();
  const [showSignOutConfirmation, setShowSignOutConfirmation] = useState(false);

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace('/(app)/admin');
  }, []);

  const openSignOutConfirmation = useCallback(() => {
    clearError();
    setShowSignOutConfirmation(true);
  }, [clearError]);

  const closeSignOutConfirmation = useCallback(() => {
    if (!isBusy) {
      clearError();
      setShowSignOutConfirmation(false);
    }
  }, [clearError, isBusy]);

  const confirmSignOut = useCallback(async () => {
    clearError();
    if (await signOut({ activeShiftHandling: 'none' })) {
      setShowSignOutConfirmation(false);
      router.replace('/');
    }
  }, [clearError, signOut]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <WorkspaceAccountPage
        errorMessage={authError?.message ?? null}
        loading={isBusy}
        onBack={goBack}
        onSignOut={openSignOutConfirmation}
        roleLabel="Адміністратор"
        sessionDescription="Завершити поточну сесію адміністратора."
        subtitle="Особиста інформація адміністратора"
        user={currentUser}
      />
      <ConfirmModal
        confirmLabel="Вийти"
        destructive
        description="Для продовження роботи потрібно буде увійти знову."
        errorMessage={authError?.message ?? null}
        loading={isBusy}
        onCancel={closeSignOutConfirmation}
        onConfirm={() => void confirmSignOut()}
        title="Вийти з акаунта?"
        visible={showSignOutConfirmation}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
});
