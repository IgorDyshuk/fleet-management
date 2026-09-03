import { SymbolView } from 'expo-symbols';
import { useMemo, type ReactNode } from 'react';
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

import type { AdminVehiclesService } from './adminVehiclesModel';
import { useAdminVehicleDetail } from './useAdminVehicleDetail';
import {
  buildVehicleHistoryEvents,
} from './vehicleHistoryPresentation';
import { VehicleHistoryCard } from './VehicleHistoryCard';

export function VehicleHistoryScreen({
  bottomPadding,
  onBack,
  service,
  vehicleId,
}: {
  bottomPadding: number;
  onBack(): void;
  service: AdminVehiclesService;
  vehicleId: string;
}) {
  const {
    lifecycleHistory,
    maintenanceHistory,
    refresh,
    shiftHistory,
    status,
  } = useAdminVehicleDetail(vehicleId, service);
  const events = useMemo(
    () =>
      buildVehicleHistoryEvents({
        lifecycleHistory,
        maintenanceHistory,
        shiftHistory,
      }),
    [lifecycleHistory, maintenanceHistory, shiftHistory],
  );
  const isLoading = status === 'loading';

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Повернутися до борта"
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
        <View style={styles.headerCopy}>
          <Text maxFontSizeMultiplier={1.15} style={styles.title}>
            Історія борта
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.subtitle}>
            Повний доступний список подій
          </Text>
        </View>
      </View>

      {isLoading ? (
        <HistoryStateCard><ActivityIndicator color={colors.primary} /></HistoryStateCard>
      ) : status === 'error' ? (
        <HistoryStateCard
          actionLabel="Спробувати ще раз"
          onAction={() => void refresh()}
          title="Не вдалося завантажити історію борта"
        />
      ) : status === 'not_found' ? (
        <HistoryStateCard
          actionLabel="Повернутися до списку"
          onAction={onBack}
          title="Борт не знайдено"
        />
      ) : (
        <FlatList
          contentContainerStyle={[
            styles.content,
            events.length === 0 && styles.emptyContent,
            { paddingBottom: bottomPadding + 24 },
          ]}
          data={events.length > 0 ? [events] : []}
          keyExtractor={() => 'vehicle-history'}
          ListEmptyComponent={<VehicleHistoryCard events={[]} />}
          refreshControl={
            <RefreshControl
              onRefresh={() => void refresh()}
              refreshing={status === 'refreshing'}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => <VehicleHistoryCard events={item} />}
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  );
}

function HistoryStateCard({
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
  headerCopy: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.72 },
  retryButton: { marginTop: 14 },
  retryText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  screen: { flex: 1 },
  stateCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 20, borderWidth: 1, justifyContent: 'center', margin: 16, minHeight: 96, padding: 18 },
  stateTitle: { color: colors.textSecondary, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: colors.textSecondary, fontSize: 14, fontWeight: '600', lineHeight: 20, marginTop: 3 },
  title: { color: colors.primary, fontSize: 24, fontWeight: '800', lineHeight: 30 },
});
