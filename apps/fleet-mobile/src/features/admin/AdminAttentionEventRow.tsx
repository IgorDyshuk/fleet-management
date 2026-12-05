import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

import type { AdminAttentionEvent } from './adminOverviewModel';
import { getAdminAttentionDescription } from './adminPickupOverdue';
import { useAdminOverdueNow } from './useAdminOverdueNow';

export function AdminAttentionEventRow({
  event,
  isLast,
  onPress,
}: {
  event: AdminAttentionEvent;
  isLast: boolean;
  onPress?: () => void;
}) {
  const now = useAdminOverdueNow(Boolean(event.pickupOverdue), event.pickupOverdue?.scheduledAt ?? null);
  const description = getAdminAttentionDescription(event, now);
  const isDanger = event.severity === 'danger';
  const content = (
    <>
      <View
        style={[
          styles.attentionBadge,
          isDanger ? styles.attentionBadgeDanger : styles.attentionBadgeWarning,
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.1}
          numberOfLines={1}
          style={[
            styles.attentionBadgeText,
            isDanger
              ? styles.attentionBadgeDangerText
              : styles.attentionBadgeWarningText,
          ]}
        >
          {event.badge}
        </Text>
      </View>
      <View style={styles.eventCopy}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventTitle}>
          {event.title}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventDescription}>
          {description}
        </Text>
      </View>
      <Text maxFontSizeMultiplier={1.1} style={styles.eventTime}>
        {event.elapsed}
      </Text>
      {onPress ? <Text style={styles.eventChevron}>›</Text> : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={[styles.eventRow, !isLast && styles.rowDivider]}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={`${event.badge}. ${event.title}. ${description}. ${event.elapsed}. Відкрити деталі події.`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.eventRow,
        !isLast && styles.rowDivider,
        pressed && styles.pressed,
      ]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  eventRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 12,
  },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  attentionBadge: {
    width: 102,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  attentionBadgeDanger: { backgroundColor: colors.dangerSoft },
  attentionBadgeWarning: { backgroundColor: colors.warningAccentSoft },
  attentionBadgeText: { fontSize: 11, fontWeight: '800' },
  attentionBadgeDangerText: { color: colors.danger },
  attentionBadgeWarningText: { color: colors.warningAccent },
  eventCopy: { flex: 1, minWidth: 0 },
  eventTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 17,
  },
  eventDescription: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  eventTime: {
    color: colors.textSecondary,
    flexShrink: 0,
    minWidth: 38,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
  },
  eventChevron: {
    color: colors.textSecondary,
    flexShrink: 0,
    width: 12,
    fontSize: 20,
    fontWeight: '400',
    lineHeight: 20,
  },
  pressed: { opacity: 0.78 },
});
