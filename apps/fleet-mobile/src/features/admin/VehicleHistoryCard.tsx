import { StyleSheet, Text, View } from 'react-native';

import { colors, shadows } from '@/constants/theme';

import type { VehicleHistoryEvent } from './vehicleHistoryPresentation';

export function VehicleHistoryCard({
  events,
}: {
  events: readonly VehicleHistoryEvent[];
}) {
  if (events.length === 0) {
    return (
      <View style={[styles.card, styles.emptyHistoryCard]}>
        <Text style={styles.emptyHistoryText}>Історії борта ще немає</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      {events.map((item, index) => (
        <VehicleHistoryRow
          isFirst={index === 0}
          item={item}
          key={item.id}
        />
      ))}
    </View>
  );
}

function VehicleHistoryRow({
  isFirst,
  item,
}: {
  isFirst: boolean;
  item: VehicleHistoryEvent;
}) {
  return (
    <View style={[styles.historyRow, !isFirst && styles.rowDivider]}>
      <View
        style={[
          styles.historyIcon,
          item.tone === 'danger' && styles.historyIconDanger,
          item.tone === 'info' && styles.historyIconInfo,
          item.tone === 'success' && styles.historyIconSuccess,
          item.tone === 'warning' && styles.historyIconWarning,
        ]}
      >
        <Text style={styles.historyIconText}>•</Text>
      </View>
      <Text maxFontSizeMultiplier={1.15} style={styles.historyTime}>
        {item.timeLabel}
      </Text>
      <Text maxFontSizeMultiplier={1.15} style={styles.historyDescription}>
        {item.description}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    ...shadows.card,
  },
  emptyHistoryCard: {
    alignItems: 'center',
    paddingVertical: 18,
  },
  emptyHistoryText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  historyDescription: {
    color: colors.text,
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    minWidth: 0,
  },
  historyIcon: {
    alignItems: 'center',
    backgroundColor: colors.disabled,
    borderRadius: 10,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  historyIconDanger: { backgroundColor: colors.dangerSoft },
  historyIconInfo: { backgroundColor: colors.infoSoft },
  historyIconSuccess: { backgroundColor: colors.successSoft },
  historyIconText: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 19,
  },
  historyIconWarning: { backgroundColor: colors.warningAccentSoft },
  historyRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    minHeight: 52,
    paddingVertical: 10,
  },
  historyTime: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
    width: 74,
  },
  rowDivider: {
    borderTopColor: colors.divider,
    borderTopWidth: 1,
  },
});
