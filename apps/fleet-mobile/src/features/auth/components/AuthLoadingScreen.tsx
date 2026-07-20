import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '@/constants/theme';

export function AuthLoadingScreen() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <ActivityIndicator color={colors.primary} size="large" />
        <Text style={styles.title}>Project Fleet</Text>
        <Text style={styles.caption}>Перевіряємо захищену сесію…</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    marginTop: 18,
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
  },
  caption: {
    marginTop: 7,
    color: colors.textSecondary,
    fontSize: 14,
  },
});
