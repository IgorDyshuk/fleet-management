import { PROJECT_TIME_ZONE } from '@project-fleet/shared';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet, Text, View } from 'react-native';

const roles = [
  {
    title: 'Логист',
    description: 'Очередь заказов, состояние автопарка и назначение машин.',
  },
  {
    title: 'Водитель',
    description: 'Выход на смену, выбор борта, задания и статусы рейса.',
  },
] as const;

export default function HomeScreen() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>МОБИЛЬНОЕ ПРИЛОЖЕНИЕ</Text>
        </View>

        <Text style={styles.title}>Project Fleet</Text>
        <Text style={styles.subtitle}>
          Единое приложение для логиста и водителя на iOS и Android.
        </Text>

        <View style={styles.roles}>
          {roles.map((role) => (
            <View key={role.title} style={styles.card}>
              <Text style={styles.cardTitle}>{role.title}</Text>
              <Text style={styles.cardText}>{role.description}</Text>
            </View>
          ))}
        </View>

        <View style={styles.status}>
          <Text style={styles.statusTitle}>Каркас готов</Text>
          <Text style={styles.statusText}>
            Следующий этап — авторизация и подключение Core API без карт и GPS.
          </Text>
          <Text style={styles.timeZone}>Часовой пояс проекта: {PROJECT_TIME_ZONE}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F7FA',
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    backgroundColor: '#E2ECF7',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  badgeText: {
    color: '#315B83',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  title: {
    marginTop: 22,
    color: '#122333',
    fontSize: 36,
    fontWeight: '800',
  },
  subtitle: {
    marginTop: 10,
    maxWidth: 430,
    color: '#536779',
    fontSize: 17,
    lineHeight: 25,
  },
  roles: {
    marginTop: 32,
    gap: 14,
  },
  card: {
    borderWidth: 1,
    borderColor: '#D9E2EA',
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    padding: 20,
  },
  cardTitle: {
    color: '#172B3D',
    fontSize: 20,
    fontWeight: '700',
  },
  cardText: {
    marginTop: 7,
    color: '#617487',
    fontSize: 15,
    lineHeight: 22,
  },
  status: {
    marginTop: 'auto',
    borderRadius: 18,
    backgroundColor: '#173C5E',
    padding: 20,
  },
  statusTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  statusText: {
    marginTop: 6,
    color: '#D8E5F0',
    fontSize: 14,
    lineHeight: 21,
  },
  timeZone: {
    marginTop: 14,
    color: '#9EC1DF',
    fontSize: 12,
  },
});
