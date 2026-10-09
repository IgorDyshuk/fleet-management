import { SymbolView } from 'expo-symbols';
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
import type { ResourceOrderHistoryService } from '@/services/resources/resourceOrderHistoryService';

import { ResourceCompletedOrdersCard } from './ResourceCompletedOrdersCard';
import { RESOURCE_COMPLETED_ORDERS_PAGE_SIZE } from './resourceOrderHistoryPresentation';
import { useResourceOrderHistory } from './useResourceOrderHistory';

export function ResourceCompletedOrdersHistoryScreen({
  bottomPadding,
  onBack,
  onOpenOrder,
  resourceId,
  resourceOrderHistoryService,
  resourceType,
}: {
  bottomPadding: number;
  onBack(): void;
  onOpenOrder(orderId: string): void;
  resourceId: string;
  resourceOrderHistoryService: ResourceOrderHistoryService;
  resourceType: 'driver' | 'vehicle';
}) {
  const history = useResourceOrderHistory({
    pageSize: RESOURCE_COMPLETED_ORDERS_PAGE_SIZE,
    pollingEnabled: false,
    resourceId,
    resourceType,
    service: resourceOrderHistoryService,
  });
  const hasItems = history.items.length > 0;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Повернутися до ресурсу"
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
          Виконані замовлення
        </Text>
      </View>

      <FlatList
        contentContainerStyle={[
          styles.content,
          !hasItems && styles.emptyContent,
          { paddingBottom: bottomPadding + 24 },
        ]}
        data={hasItems ? [history.items] : []}
        keyExtractor={() => 'completed-orders'}
        ListEmptyComponent={
          <ResourceCompletedOrdersCard
            items={[]}
            onOpenOrder={onOpenOrder}
            resourceType={resourceType}
            status={history.status}
          />
        }
        ListFooterComponent={
          hasItems && history.hasMore ? (
            <View style={styles.loadMoreContainer}>
              {history.loadMoreError ? (
                <Text accessibilityRole="alert" style={styles.loadMoreError}>
                  Не вдалося завантажити наступну сторінку
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={history.isLoadingMore}
                onPress={() => void history.loadMore()}
                style={({ pressed }) => [
                  styles.loadMoreButton,
                  pressed && styles.pressed,
                  history.isLoadingMore && styles.loadMoreButtonDisabled,
                ]}
              >
                {history.isLoadingMore ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Text style={styles.loadMoreText}>
                    {history.loadMoreError ? 'Спробувати ще раз' : 'Завантажити ще'}
                  </Text>
                )}
              </Pressable>
            </View>
          ) : null
        }
        refreshControl={
          <RefreshControl
            onRefresh={() => void history.refresh()}
            refreshing={history.status === 'loading'}
            tintColor={colors.primary}
          />
        }
        renderItem={({ item }) => (
          <ResourceCompletedOrdersCard
            items={item}
            onOpenOrder={onOpenOrder}
            resourceType={resourceType}
            status="success"
          />
        )}
        showsVerticalScrollIndicator={false}
      />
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
  loadMoreButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  loadMoreButtonDisabled: { opacity: 0.7 },
  loadMoreContainer: { gap: 8, paddingTop: 12 },
  loadMoreError: { color: colors.danger, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  loadMoreText: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.72 },
  screen: { flex: 1 },
  title: { color: colors.primary, flex: 1, fontSize: 24, fontWeight: '800', lineHeight: 30, minWidth: 0 },
});
