import type { Href } from 'expo-router';
import { router } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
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
            <ActivityIndicator color="#173C5E" />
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
    backgroundColor: '#F4F7FA',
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
    borderRadius: 999,
    backgroundColor: '#E2ECF7',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  badgeDot: {
    width: 7,
    height: 7,
    borderRadius: 99,
    backgroundColor: '#2C8C62',
  },
  badgeText: {
    color: '#315B83',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  title: {
    marginTop: 22,
    color: '#122333',
    fontSize: 38,
    fontWeight: '800',
  },
  subtitle: {
    marginTop: 10,
    color: '#536779',
    fontSize: 16,
    lineHeight: 24,
  },
  sectionHeader: {
    marginTop: 32,
    marginBottom: 14,
  },
  sectionTitle: {
    color: '#172B3D',
    fontSize: 20,
    fontWeight: '800',
  },
  sectionHint: {
    marginTop: 4,
    color: '#718292',
    fontSize: 13,
  },
  roles: {
    gap: 14,
  },
  card: {
    borderWidth: 1,
    borderColor: '#D9E2EA',
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    padding: 20,
  },
  cardEyebrow: {
    color: '#60809D',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  cardTitle: {
    marginTop: 10,
    color: '#172B3D',
    fontSize: 24,
    fontWeight: '800',
  },
  userName: {
    marginTop: 3,
    color: '#315B83',
    fontSize: 14,
    fontWeight: '700',
  },
  cardText: {
    marginTop: 10,
    color: '#617487',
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
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    padding: 20,
  },
  loadingText: {
    color: '#536779',
    fontSize: 14,
  },
  note: {
    marginTop: 20,
    borderRadius: 18,
    backgroundColor: '#173C5E',
    padding: 18,
  },
  noteTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  noteText: {
    marginTop: 6,
    color: '#D8E5F0',
    fontSize: 13,
    lineHeight: 20,
  },
});
