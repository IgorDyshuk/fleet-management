import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import { useAppServices } from '@/state/AppServicesProvider';

import {
  AdminOverviewRefreshError,
  AdminOverviewStateCard,
} from './AdminOverviewFeedback';
import { AdminRecentEventRow } from './AdminRecentEventRow';
import { getSortedRecentEvents } from './adminOverviewSelectors';
import { useAdminOverview } from './useAdminOverview';

export function AdminEventsScreen() {
  const insets = useSafeAreaInsets();
  const { adminOverviewService } = useAppServices();
  const { error, model, refresh, status } = useAdminOverview(adminOverviewService);
  const events = useMemo(
    () => (model ? getSortedRecentEvents(model.recentEvents) : []),
    [model],
  );

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace('/(app)/admin');
  }, []);

  const openEventTarget = useCallback((event: (typeof events)[number]) => {
    if (!event.targetId || !event.targetType) {
      return;
    }

    if (event.targetType === 'order') {
      router.push(`/(app)/admin/orders/${event.targetId}`);
      return;
    }

    if (event.targetType === 'vehicle') {
      router.push(`/(app)/admin/vehicles/${event.targetId}`);
      return;
    }

    router.push(`/(app)/admin/people/${event.targetId}`);
  }, []);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Повернутися до огляду"
          accessibilityRole="button"
          hitSlop={8}
          onPress={goBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <SymbolView
            fallback={<Text style={styles.backFallback}>‹</Text>}
            name={{
              ios: 'chevron.left',
              android: 'arrow_back',
              web: 'arrow_back',
            }}
            size={21}
            tintColor={colors.primary}
          />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text maxFontSizeMultiplier={1.15} style={styles.title}>
            Всі події
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.subtitle}>
            Повний доступний список подій
          </Text>
        </View>
      </View>

      {!model ? (
        <AdminOverviewStateCard
          error={error}
          onRefresh={refresh}
          status={status}
        />
      ) : (
        <FlatList
          ListEmptyComponent={<AdminEventsEmptyState />}
          ListHeaderComponent={
            error ? <AdminOverviewRefreshError onRefresh={refresh} /> : null
          }
          contentContainerStyle={[
            styles.listContent,
            {
              paddingBottom: Math.max(insets.bottom + 18, 28),
            },
          ]}
          data={events}
          keyExtractor={(event) => event.id}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              onRefresh={refresh}
              refreshing={status === 'refreshing'}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item, index }) => (
            <View
              style={[
                styles.eventCardRow,
                index === 0 && styles.eventCardRowFirst,
                index === events.length - 1 && styles.eventCardRowLast,
              ]}
            >
              <AdminRecentEventRow
                event={item}
                isLast={index === events.length - 1}
                onPress={
                  item.targetId && item.targetType
                    ? () => openEventTarget(item)
                    : undefined
                }
              />
            </View>
          )}
          showsVerticalScrollIndicator={false}
          style={styles.list}
        />
      )}
    </SafeAreaView>
  );
}

function AdminEventsEmptyState() {
  return (
    <View style={styles.emptyCard}>
      <Text style={styles.emptyTitle}>Подій поки немає</Text>
      <Text style={styles.emptyText}>
        Нові події з’являться тут після змін у системі.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 15,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  backFallback: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 30,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  title: {
    color: colors.primary,
    fontSize: 30,
    fontWeight: '800',
    lineHeight: 36,
  },
  subtitle: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  list: { flex: 1 },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  eventCardRow: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
  },
  eventCardRowFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    ...shadows.card,
  },
  eventCardRowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
  },
  emptyCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 20,
    ...shadows.card,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyText: {
    marginTop: 6,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  pressed: { opacity: 0.78 },
});
