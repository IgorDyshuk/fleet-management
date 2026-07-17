import type { Href } from 'expo-router';
import { router } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { useFleet } from '@/state/FleetProvider';

const roleCopy = {
  logist: {
    eyebrow: 'КЕРУВАННЯ АВТОПАРКОМ',
    title: 'Логіст',
    description: 'Борти, активні зміни та адміністративне завершення зміни.',
    route: '/logist',
  },
  driver: {
    eyebrow: 'РОБОТА НА ЛІНІЇ',
    title: 'Водій',
    description: 'Вибір борта, початок зміни та передача автомобіля.',
    route: '/driver',
  },
} as const;

export default function HomeScreen() {
  const { users, isReady, isBusy, signIn, clearError } = useFleet();
  const demoUsers = users.filter(
    (user) => user.role === 'logist' || user.role === 'driver',
  );

  const handleSignIn = async (userId: string) => {
    clearError();
    const user = await signIn(userId);
    if (!user || (user.role !== 'logist' && user.role !== 'driver')) {
      return;
    }

    router.replace(roleCopy[user.role].route as Href);
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.badge}>
          <View style={styles.badgeDot} />
          <Text style={styles.badgeText}>CORE MVP • MOCK API</Text>
        </View>

        <Text style={styles.title}>Project Fleet</Text>
        <Text style={styles.subtitle}>
          Перший робочий сценарій мобільного застосунку: водій приймає борт, а
          логіст контролює активну зміну.
        </Text>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Демо-вхід</Text>
          <Text style={styles.sectionHint}>Оберіть роль для перевірки сценарію</Text>
        </View>

        {!isReady ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.loadingText}>Готуємо тестові дані…</Text>
          </View>
        ) : (
          <View style={styles.roles}>
            {demoUsers.map((user) => {
              const copy = roleCopy[user.role as 'logist' | 'driver'];
              return (
                <View key={user.id} style={styles.card}>
                  <Text style={styles.cardEyebrow}>{copy.eyebrow}</Text>
                  <Text style={styles.cardTitle}>{copy.title}</Text>
                  <Text style={styles.userName}>{user.fullName}</Text>
                  <Text style={styles.cardText}>{copy.description}</Text>
                  <View style={styles.cardAction}>
                    <ActionButton
                      disabled={isBusy}
                      loading={isBusy}
                      onPress={() => void handleSignIn(user.id)}
                    >
                      Увійти як {copy.title.toLowerCase()}
                    </ActionButton>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <View style={styles.note}>
          <Text style={styles.noteTitle}>Що важливо</Text>
          <Text style={styles.noteText}>
            Роль зараз обирається лише для демо. Після підключення backend вона
            приходитиме із захищеної сесії користувача.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  container: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  badgeDot: {
    width: 7,
    height: 7,
    borderRadius: 99,
    backgroundColor: colors.successDot,
  },
  badgeText: {
    color: colors.primaryText,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  title: {
    marginTop: 22,
    color: colors.text,
    fontSize: 38,
    fontWeight: '800',
  },
  subtitle: {
    marginTop: 10,
    color: colors.textSecondary,
    fontSize: 16,
    lineHeight: 24,
  },
  sectionHeader: {
    marginTop: 32,
    marginBottom: 14,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
  },
  sectionHint: {
    marginTop: 4,
    color: colors.textMuted,
    fontSize: 13,
  },
  roles: {
    gap: 14,
  },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
    padding: 20,
    ...shadows.card,
  },
  cardEyebrow: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  cardTitle: {
    marginTop: 10,
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
  },
  userName: {
    marginTop: 3,
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '700',
  },
  cardText: {
    marginTop: 10,
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 21,
  },
  cardAction: {
    marginTop: 18,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 20,
  },
  loadingText: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  note: {
    marginTop: 20,
    borderRadius: 18,
    backgroundColor: colors.primary,
    padding: 18,
    ...shadows.card,
  },
  noteTitle: {
    color: colors.onPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
  noteText: {
    marginTop: 6,
    color: colors.onPrimaryMuted,
    fontSize: 13,
    lineHeight: 20,
  },
});
