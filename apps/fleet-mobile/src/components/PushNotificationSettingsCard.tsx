import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';
import { usePushNotifications } from '@/state/PushNotificationsProvider';

const copyFor = (
  permission: ReturnType<typeof usePushNotifications>['permissionStatus'],
  delivery: ReturnType<typeof usePushNotifications>['deliveryStatus'],
) => {
  if (permission === 'granted' && delivery === 'registered') {
    return { action: null, description: 'Увімкнено для цього пристрою.', title: 'Робочі сповіщення' };
  }
  if (permission === 'granted') {
    return {
      action: 'Повторити',
      description: delivery === 'registering'
        ? 'Підключаємо цей пристрій…'
        : 'Дозвіл надано, але пристрій ще не підключено до доставки.',
      title: 'Робочі сповіщення',
    };
  }
  if (permission === 'deferred') {
    return {
      action: 'Відкрити налаштування',
      description: 'Ви відклали запит. Увімкнути можна в системних налаштуваннях.',
      title: 'Робочі сповіщення вимкнені',
    };
  }
  if (permission === 'denied') {
    return {
      action: 'Відкрити налаштування',
      description: 'Системний дозвіл вимкнено. Увімкніть його для цього застосунку.',
      title: 'Робочі сповіщення вимкнені',
    };
  }
  if (permission === 'unavailable') {
    return {
      action: null,
      description: 'Доступні в iOS або Android development/release build.',
      title: 'Робочі сповіщення недоступні',
    };
  }
  return {
    action: 'Увімкнути',
    description: 'Отримуйте зміни рейсів і поломки, коли застосунок закритий.',
    title: 'Робочі сповіщення',
  };
};

export function PushNotificationSettingsCard() {
  const {
    deliveryStatus,
    openSystemSettings,
    permissionStatus,
    requestPermission,
    retryRegistration,
  } =
    usePushNotifications();
  const copy = copyFor(permissionStatus, deliveryStatus);

  if (permissionStatus === 'checking') return null;

  const onPress = () => {
    if (permissionStatus === 'granted') {
      void retryRegistration();
      return;
    }
    if (permissionStatus === 'prompt') {
      void requestPermission();
      return;
    }
    if (permissionStatus === 'deferred' || permissionStatus === 'denied') {
      void openSystemSettings();
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.icon}>
        <SymbolView
          fallback={<Text style={styles.iconFallback}>◉</Text>}
          name={{ android: 'notifications', ios: 'bell.fill', web: 'notifications' }}
          size={20}
          tintColor={colors.primary}
        />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.description}>{copy.description}</Text>
        {deliveryStatus === 'error' ? (
          <Text style={styles.error}>Не вдалося підключити доставку. Спробуйте ще раз.</Text>
        ) : null}
      </View>
      {copy.action ? (
        <Pressable accessibilityRole="button" onPress={onPress} style={styles.action}>
          <Text style={styles.actionText}>{copy.action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  action: { alignSelf: 'flex-start', marginTop: 11 },
  actionText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  card: {
    flexDirection: 'row', gap: 11, borderWidth: 1, borderColor: colors.borderSubtle,
    borderRadius: 18, backgroundColor: colors.surfaceMuted, padding: 14,
  },
  copy: { flex: 1, minWidth: 0 },
  description: { marginTop: 3, color: colors.textSecondary, fontSize: 12, fontWeight: '600', lineHeight: 18 },
  error: { marginTop: 5, color: colors.danger, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primarySoft },
  iconFallback: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  title: { color: colors.text, fontSize: 14, fontWeight: '800', lineHeight: 19 },
});
