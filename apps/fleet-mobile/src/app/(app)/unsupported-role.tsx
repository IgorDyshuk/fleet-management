import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAuthUserDisplayName } from '@project-fleet/shared';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { useAuth } from '@/state/AuthProvider';

export default function UnsupportedRoleScreen() {
  const { currentUser, isBusy, signOut } = useAuth();

  const exit = async () => {
    if (await signOut({ activeShiftHandling: 'none' })) {
      router.replace('/');
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.card}>
          <View style={styles.roleMark}>
            <Text style={styles.roleMarkText}>WEB</Text>
          </View>
          <Text style={styles.eyebrow}>ДИСПЕТЧЕР</Text>
          <Text style={styles.title}>Ця роль працює у веб-кабінеті</Text>
          <Text style={styles.userName}>
            {currentUser ? getAuthUserDisplayName(currentUser) : null}
          </Text>
          <Text style={styles.description}>
            Для створення та редагування замовлень відкрийте Project Fleet на
            комп’ютері. Роль визначена сервером і не перемикається вручну.
          </Text>
          <View style={styles.action}>
            <ActionButton
              loading={isBusy}
              onPress={() => void exit()}
              variant="secondary"
            >
              Вийти з облікового запису
            </ActionButton>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    backgroundColor: colors.surface,
    padding: 24,
    ...shadows.card,
  },
  roleMark: {
    minWidth: 72,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
  },
  roleMarkText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  eyebrow: {
    marginTop: 20,
    color: colors.primaryText,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    marginTop: 7,
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  userName: {
    marginTop: 7,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  description: {
    marginTop: 14,
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  action: {
    alignSelf: 'stretch',
    marginTop: 24,
  },
});
