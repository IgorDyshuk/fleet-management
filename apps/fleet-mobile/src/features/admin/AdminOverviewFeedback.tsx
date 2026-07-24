import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, shadows } from '@/constants/theme';

export type AdminOverviewStatus =
  | 'error'
  | 'idle'
  | 'loading'
  | 'refreshing'
  | 'success';

export function AdminOverviewStateCard({
  error,
  onRefresh,
  status,
}: {
  error: Error | null;
  onRefresh(): void;
  status: AdminOverviewStatus;
}) {
  if (status === 'loading' || status === 'idle' || status === 'refreshing') {
    return (
      <View style={styles.overviewStateCard}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.overviewStateText}>Завантажуємо стан системи…</Text>
      </View>
    );
  }

  return (
    <View style={styles.overviewStateCard}>
      <Text style={styles.overviewStateTitle}>Не вдалося завантажити огляд</Text>
      <Text style={styles.overviewStateText}>
        {error?.message ?? 'Перевірте підключення та повторіть спробу.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onRefresh}
        style={({ pressed }) => [styles.overviewRetryButton, pressed && styles.pressed]}
      >
        <Text style={styles.overviewRetryText}>Оновити</Text>
      </Pressable>
    </View>
  );
}

export function AdminOverviewRefreshError({ onRefresh }: { onRefresh(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onRefresh}
      style={({ pressed }) => [styles.overviewRefreshError, pressed && styles.pressed]}
    >
      <Text style={styles.overviewRefreshErrorText}>
        Не вдалося оновити дані. Натисніть, щоб повторити.
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overviewStateCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 20,
    backgroundColor: colors.surface,
    gap: 10,
    marginTop: 22,
    padding: 20,
    ...shadows.card,
  },
  overviewStateTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  overviewStateText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  overviewRetryButton: {
    borderRadius: 12,
    backgroundColor: colors.primary,
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  overviewRetryText: { color: colors.onPrimary, fontSize: 13, fontWeight: '800' },
  overviewRefreshError: {
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 14,
    backgroundColor: colors.dangerSurface,
    marginTop: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  overviewRefreshErrorText: { color: colors.dangerStrong, fontSize: 12, fontWeight: '700' },
  pressed: { opacity: 0.78 },
});
