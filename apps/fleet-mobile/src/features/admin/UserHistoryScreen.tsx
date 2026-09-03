import { SymbolView } from 'expo-symbols';
import { type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, shadows } from '@/constants/theme';

import type { AdminUsersService } from './adminUsersModel';
import { UserActivityCard } from './UserActivityCard';
import { useAdminUserDetail } from './useAdminUserDetail';
import { getUserHistoryTitle } from './userHistoryPresentation';

export function UserHistoryScreen({
  bottomPadding,
  onBack,
  service,
  userId,
}: {
  bottomPadding: number;
  onBack(): void;
  service: AdminUsersService;
  userId: string;
}) {
  const { refresh, status, user } = useAdminUserDetail(userId, 0, service);
  const activity = user?.activity ?? [];
  const title = user ? getUserHistoryTitle(user.role) : 'Історія користувача';

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Повернутися до користувача"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <SymbolView
            fallback={<Text style={styles.backFallback}>‹</Text>}
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            size={21}
            tintColor={colors.primary}
          />
        </Pressable>
        <Text maxFontSizeMultiplier={1.15} style={styles.title}>
          {title}
        </Text>
      </View>

      {status === 'loading' ? (
        <UserHistoryStateCard>
          <ActivityIndicator color={colors.primary} />
        </UserHistoryStateCard>
      ) : status === 'error' ? (
        <UserHistoryStateCard
          actionLabel="Спробувати ще раз"
          onAction={() => void refresh()}
          title="Не вдалося завантажити історію користувача"
        />
      ) : status === 'not_found' ? (
        <UserHistoryStateCard
          actionLabel="Повернутися до списку"
          onAction={onBack}
          title="Користувача не знайдено"
        />
      ) : (
        <FlatList
          contentContainerStyle={[
            styles.content,
            activity.length === 0 && styles.emptyContent,
            { paddingBottom: bottomPadding + 24 },
          ]}
          data={activity.length > 0 ? [activity] : []}
          keyExtractor={() => 'user-history'}
          ListEmptyComponent={<UserActivityCard activity={[]} />}
          refreshControl={
            <RefreshControl
              onRefresh={() => void refresh()}
              refreshing={status === 'refreshing'}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => <UserActivityCard activity={item} />}
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  );
}

function UserHistoryStateCard({
  actionLabel,
  children,
  onAction,
  title,
}: {
  actionLabel?: string;
  children?: ReactNode;
  onAction?: () => void;
  title?: string;
}) {
  return (
    <View style={styles.stateCard}>
      {title ? <Text style={styles.stateTitle}>{title}</Text> : null}
      {children ?? null}
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={styles.retryButton}>
          <Text style={styles.retryText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.borderSubtle,
    borderRadius: 15,
    borderWidth: 1,
    height: 44,
    justifyContent: 'center',
    width: 44,
    ...shadows.card,
  },
  backFallback: { color: colors.primary, fontSize: 28, fontWeight: '700' },
  content: { paddingHorizontal: 16, paddingTop: 12 },
  emptyContent: { flexGrow: 1 },
  header: { alignItems: 'center', flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 14 },
  pressed: { opacity: 0.72 },
  retryButton: { marginTop: 14 },
  retryText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  screen: { flex: 1 },
  stateCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 20, borderWidth: 1, justifyContent: 'center', margin: 16, minHeight: 96, padding: 18 },
  stateTitle: { color: colors.textSecondary, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  title: { color: colors.primary, flex: 1, fontSize: 24, fontWeight: '800', lineHeight: 30, minWidth: 0 },
});
