import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { useAuth } from '@/state/AuthProvider';

export default function AdminEntryScreen() {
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
            <Text style={styles.roleMarkText}>A</Text>
          </View>
          <Text style={styles.eyebrow}>АДМІНІСТРАТОР</Text>
          <Text style={styles.title}>{currentUser?.fullName}</Text>
          <Text style={styles.description}>
            Вхід і маршрутизація для адміністратора вже працюють. Мобільні
            інструменти керування користувачами додамо окремим етапом.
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
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: colors.primary,
  },
  roleMarkText: {
    color: colors.onPrimary,
    fontSize: 28,
    fontWeight: '800',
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
    fontSize: 23,
    fontWeight: '800',
    textAlign: 'center',
  },
  description: {
    marginTop: 12,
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
