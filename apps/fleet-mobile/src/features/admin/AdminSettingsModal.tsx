import {
  getAuthUserDisplayName,
  type AuthSessionUser,
} from '@project-fleet/shared';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { PushNotificationSettingsCard } from '@/components/PushNotificationSettingsCard';
import { colors } from '@/constants/theme';
import { DriverModal } from '@/features/driver/components/DriverModal';

interface AdminSettingsModalProps {
  currentUser: AuthSessionUser | null;
  errorMessage: string | null;
  loading: boolean;
  visible: boolean;
  onClose(): void;
  onConfirmSignOut(): Promise<boolean>;
}

export function AdminSettingsModal({
  currentUser,
  errorMessage,
  loading,
  visible,
  onClose,
  onConfirmSignOut,
}: AdminSettingsModalProps) {
  const [mode, setMode] = useState<'confirm_sign_out' | 'settings'>('settings');

  const requestSignOut = () => {
    if (!loading) {
      setMode('confirm_sign_out');
    }
  };

  const cancelSignOut = () => {
    if (!loading) {
      setMode('settings');
    }
  };

  const closeSettings = () => {
    if (!loading) {
      setMode('settings');
      onClose();
    }
  };

  const confirmSignOut = async () => {
    if (loading) {
      return;
    }

    const didSignOut = await onConfirmSignOut();

    if (!didSignOut) {
      setMode('settings');
    }
  };

  const isConfirmingSignOut = mode === 'confirm_sign_out';

  return (
    <DriverModal
      contentTransitionKey={mode}
      dismissible={!loading}
      footer={
        isConfirmingSignOut ? (
          <View style={styles.confirmFooter}>
            <ActionButton
              loading={loading}
              onPress={() => void confirmSignOut()}
              variant="danger"
            >
              {loading ? 'Вихід…' : 'Вийти'}
            </ActionButton>
            <ActionButton
              disabled={loading}
              onPress={cancelSignOut}
              variant="secondary"
            >
              Скасувати
            </ActionButton>
          </View>
        ) : undefined
      }
      onClose={closeSettings}
      title={isConfirmingSignOut ? 'Вийти з акаунта?' : 'Налаштування'}
      visible={visible}
    >
      {isConfirmingSignOut ? (
        <View>
          <Text maxFontSizeMultiplier={1.15} style={styles.confirmDescription}>
            Для продовження роботи потрібно буде увійти знову.
          </Text>

          {errorMessage ? (
            <View accessibilityRole="alert" style={styles.errorCard}>
              <Text maxFontSizeMultiplier={1.15} style={styles.errorText}>
                {errorMessage}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <>
          <View style={styles.profileCard}>
            <View style={styles.avatar}>
              <SymbolView
                fallback={<Text style={styles.avatarFallback}>A</Text>}
                name={{
                  ios: 'person.crop.circle',
                  android: 'account_circle',
                  web: 'account_circle',
                }}
                size={28}
                tintColor={colors.primary}
              />
            </View>
            <View style={styles.profileCopy}>
              <Text
                maxFontSizeMultiplier={1.15}
                numberOfLines={1}
                style={styles.userName}
              >
                {currentUser
                  ? getAuthUserDisplayName(currentUser)
                  : 'Адміністратор'}
              </Text>
              <Text maxFontSizeMultiplier={1.15} style={styles.userRole}>
                Адміністратор
              </Text>
            </View>
          </View>

          {errorMessage ? (
            <View accessibilityRole="alert" style={styles.errorCard}>
              <Text maxFontSizeMultiplier={1.15} style={styles.errorText}>
                {errorMessage}
              </Text>
            </View>
          ) : null}

          <View style={styles.notificationSettings}>
            <PushNotificationSettingsCard />
          </View>

          <Pressable
            accessibilityLabel="Вийти з акаунта"
            accessibilityRole="button"
            accessibilityState={{ disabled: loading }}
            disabled={loading}
            onPress={requestSignOut}
            style={({ pressed }) => [
              styles.signOutButton,
              pressed && !loading && styles.pressed,
              loading && styles.disabled,
            ]}
          >
            <View style={styles.signOutIcon}>
              <SymbolView
                fallback={<Text style={styles.signOutFallback}>↩</Text>}
                name={{
                  ios: 'rectangle.portrait.and.arrow.right',
                  android: 'logout',
                  web: 'logout',
                }}
                size={22}
                tintColor={colors.danger}
              />
            </View>
            <View style={styles.signOutCopy}>
              <Text maxFontSizeMultiplier={1.15} style={styles.signOutTitle}>
                {loading ? 'Вихід…' : 'Вийти з акаунта'}
              </Text>
              <Text
                maxFontSizeMultiplier={1.15}
                style={styles.signOutDescription}
              >
                Завершити поточну сесію адміністратора.
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </>
      )}
    </DriverModal>
  );
}

const styles = StyleSheet.create({
  profileCard: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    padding: 14,
  },
  avatar: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
  },
  avatarFallback: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
  },
  profileCopy: {
    flex: 1,
    minWidth: 0,
  },
  notificationSettings: { marginTop: 14 },
  userName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 20,
  },
  userRole: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
  },
  errorCard: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 16,
    backgroundColor: colors.dangerSurface,
    padding: 12,
  },
  errorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  signOutButton: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 18,
    backgroundColor: colors.dangerSurface,
    padding: 14,
  },
  signOutIcon: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
    backgroundColor: colors.dangerSoft,
  },
  signOutFallback: {
    color: colors.danger,
    fontSize: 18,
    fontWeight: '800',
  },
  signOutCopy: {
    flex: 1,
    minWidth: 0,
  },
  signOutTitle: {
    color: colors.danger,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
  },
  signOutDescription: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  chevron: {
    color: colors.danger,
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 26,
  },
  confirmDescription: {
    color: colors.textSecondary,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },
  confirmFooter: {
    gap: 10,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  disabled: {
    opacity: 0.54,
  },
});
