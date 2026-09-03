import { SymbolView } from 'expo-symbols';
import {
  Pressable,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';

import { colors } from '@/constants/theme';

import {
  formatLogistResourceSchedule,
  formatLogistResourceTime,
  getLogistResourceOperationLabel,
  type LogistResourceStatusTone,
  type LogistVehicleResourceItem,
} from './logistResourcesModel';

const getResourceStatusBadgeLabel = (label: string) =>
  label === 'До призначення' ? 'До\nпризначення' : label;

export function LogistVehicleResourceCard({
  item,
  onPress,
  testID,
}: {
  item: LogistVehicleResourceItem;
  onPress(): void;
  testID?: string;
}) {
  const hasActiveShift = Boolean(item.shift && item.driver);
  const accessibilityDetails = [
    item.model,
    item.vehicle.plateNumber,
    item.classLabel,
    item.operationalLabel,
    hasActiveShift ? `водій ${item.driver?.fullName}` : 'активної зміни немає',
    item.currentOrder
      ? `поточне замовлення ${item.currentOrder.orderNumber}`
      : null,
  ]
    .filter(Boolean)
    .join(', ');
  const statusStyleByTone: Record<
    LogistResourceStatusTone,
    {
      badge: ViewStyle;
      dot: ViewStyle;
      text: TextStyle;
    }
  > = {
    danger: {
      badge: styles.statusBadgeDanger,
      dot: styles.statusDotDanger,
      text: styles.statusTextDanger,
    },
    info: {
      badge: styles.statusBadgeInfo,
      dot: styles.statusDotInfo,
      text: styles.statusTextInfo,
    },
    muted: {
      badge: styles.statusBadgeMuted,
      dot: styles.statusDotMuted,
      text: styles.statusTextMuted,
    },
    success: {
      badge: styles.statusBadgeSuccess,
      dot: styles.statusDotSuccess,
      text: styles.statusTextSuccess,
    },
    warning: {
      badge: styles.statusBadgeWarning,
      dot: styles.statusDotWarning,
      text: styles.statusTextWarning,
    },
  };
  const statusStyles = statusStyleByTone[item.statusTone];

  return (
    <Pressable
      accessibilityLabel={`Відкрити борт: ${accessibilityDetails}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      testID={testID}
    >
      <View style={styles.topRow}>
        <View style={styles.titleGroup}>
          <View style={[styles.statusDot, statusStyles.dot]} />
          <View style={styles.titleCopy}>
            <Text numberOfLines={1} style={styles.model}>
              {item.model}
            </Text>
            <View style={styles.metaRow}>
              <Text numberOfLines={1} style={styles.number}>
                {item.vehicle.plateNumber}
              </Text>
              <View style={styles.classBadge}>
                <Text style={styles.classText}>{item.classLabel}</Text>
              </View>
            </View>
          </View>
        </View>
        <View style={styles.statusGroup}>
          <View style={[styles.statusBadge, statusStyles.badge]}>
            <Text
              numberOfLines={2}
              style={[styles.statusText, statusStyles.text]}
            >
              {getResourceStatusBadgeLabel(item.operationalLabel)}
            </Text>
          </View>
          <SymbolView
            fallback={<Text style={styles.chevronFallback}>›</Text>}
            name={{
              android: 'chevron_right',
              ios: 'chevron.right',
              web: 'chevron_right',
            }}
            size={18}
            tintColor={colors.textSecondary}
          />
        </View>
      </View>

      {item.isRepair ? (
        <View style={styles.repairBlock}>
          <SymbolView
            fallback={<Text style={styles.repairFallback}>⌕</Text>}
            name={{
              android: 'build',
              ios: 'wrench.and.screwdriver',
              web: 'build',
            }}
            size={20}
            tintColor={colors.danger}
          />
          <View style={styles.repairCopy}>
            <Text style={styles.repairLabel}>Несправність</Text>
            <Text style={styles.repairText}>Потрібна діагностика</Text>
          </View>
        </View>
      ) : (
        <>
          <View style={styles.infoColumns}>
            <View style={styles.infoColumn}>
              <Text style={styles.infoLabel}>
                {hasActiveShift ? 'Водій на зміні' : 'Водій'}
              </Text>
              <Text numberOfLines={2} style={styles.infoValue}>
                {hasActiveShift
                  ? item.driver?.fullName
                  : 'Немає активної зміни'}
              </Text>
              {item.shift ? (
                <View style={styles.infoMetaRow}>
                  <SymbolView
                    fallback={<Text style={styles.metaFallback}>◷</Text>}
                    name={{
                      android: 'schedule',
                      ios: 'clock',
                      web: 'schedule',
                    }}
                    size={14}
                    tintColor={colors.textSecondary}
                  />
                  <Text style={styles.infoMeta}>
                    Початок зміни: {formatLogistResourceTime(item.shift.startedAt)}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.columnDivider} />
            <View style={styles.infoColumn}>
              <Text style={styles.infoLabel}>Поточне замовлення</Text>
              <Text numberOfLines={1} style={styles.infoValue}>
                {item.currentOrder?.orderNumber ?? 'Немає'}
              </Text>
              {item.currentOrder ? (
                <Text numberOfLines={2} style={styles.currentOrderOperation}>
                  {getLogistResourceOperationLabel(item.currentOrder)}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.bottomColumns}>
            <View style={styles.bottomColumn}>
              <SymbolView
                fallback={<Text style={styles.metaFallback}>▦</Text>}
                name={{
                  android: 'calendar_month',
                  ios: 'calendar',
                  web: 'calendar_month',
                }}
                size={17}
                tintColor={colors.textSecondary}
              />
              <View style={styles.bottomCopy}>
                <Text style={styles.bottomLabel}>
                  Наступні
                  {item.upcomingOrders.length
                    ? ` (${item.upcomingOrders.length})`
                    : ''}
                </Text>
                <Text numberOfLines={2} style={styles.bottomValue}>
                  {item.upcomingOrders.length
                    ? item.upcomingOrders
                        .slice(0, 2)
                        .map((order) =>
                          formatLogistResourceSchedule(order.scheduledAt),
                        )
                        .join(', ')
                    : 'Немає'}
                </Text>
              </View>
            </View>
            <View style={styles.bottomColumn}>
              <SymbolView
                fallback={<Text style={styles.metaFallback}>◷</Text>}
                name={{ android: 'schedule', ios: 'clock', web: 'schedule' }}
                size={17}
                tintColor={colors.textSecondary}
              />
              <View style={styles.bottomCopy}>
                <Text style={styles.bottomLabel}>Вільне вікно</Text>
                <Text numberOfLines={2} style={styles.bottomValue}>
                  {item.freeWindow}
                </Text>
              </View>
            </View>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
    padding: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  statusDot: { width: 10, height: 10, marginTop: 7, borderRadius: 5 },
  statusDotDanger: { backgroundColor: colors.danger },
  statusDotInfo: { backgroundColor: colors.info },
  statusDotMuted: { backgroundColor: colors.borderInteractive },
  statusDotSuccess: { backgroundColor: colors.successDot },
  statusDotWarning: { backgroundColor: colors.warningAccent },
  titleCopy: { flex: 1, minWidth: 0 },
  model: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 21,
  },
  number: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
  },
  metaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  classBadge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  classText: {
    color: colors.textSecondary,
    fontSize: 9,
    fontWeight: '800',
  },
  statusGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statusBadge: {
    maxWidth: 104,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  statusBadgeDanger: { backgroundColor: colors.dangerSoft },
  statusBadgeInfo: { backgroundColor: colors.infoSoft },
  statusBadgeMuted: { backgroundColor: colors.surfaceMuted },
  statusBadgeSuccess: { backgroundColor: colors.successSoft },
  statusBadgeWarning: { backgroundColor: colors.warningSoft },
  statusText: {
    fontSize: 9,
    fontWeight: '800',
    lineHeight: 11,
    textAlign: 'center',
  },
  statusTextDanger: { color: colors.danger },
  statusTextInfo: { color: colors.info },
  statusTextMuted: { color: colors.textSecondary },
  statusTextSuccess: { color: colors.success },
  statusTextWarning: { color: colors.warning },
  chevronFallback: {
    color: colors.textSecondary,
    fontSize: 25,
    lineHeight: 24,
  },
  infoColumns: { flexDirection: 'row', gap: 12, marginTop: 17 },
  infoColumn: { flex: 1, minWidth: 0 },
  columnDivider: {
    width: 1,
    marginVertical: 1,
    backgroundColor: colors.divider,
  },
  infoLabel: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '700',
  },
  infoValue: {
    marginTop: 4,
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 17,
  },
  infoMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 7,
  },
  infoMeta: {
    color: colors.textSecondary,
    fontSize: 9,
    fontWeight: '600',
    lineHeight: 13,
  },
  metaFallback: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  currentOrderOperation: {
    marginTop: 7,
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 14,
  },
  divider: {
    height: 1,
    marginVertical: 12,
    backgroundColor: colors.divider,
  },
  bottomColumns: { flexDirection: 'row', gap: 12 },
  bottomColumn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  bottomCopy: { flex: 1, minWidth: 0 },
  bottomLabel: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '700',
  },
  bottomValue: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 14,
  },
  repairBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 20,
    paddingTop: 2,
    paddingBottom: 3,
  },
  repairCopy: { flex: 1 },
  repairLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
  repairText: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  repairFallback: {
    color: colors.danger,
    fontSize: 18,
    fontWeight: '800',
  },
  pressed: { opacity: 0.78 },
});
