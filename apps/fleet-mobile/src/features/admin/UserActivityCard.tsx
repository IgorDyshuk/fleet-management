import { StyleSheet, Text, View } from 'react-native';

import { colors, shadows } from '@/constants/theme';

import type { AdminUserActivityItem } from './adminUsersModel';

export function UserActivityCard({
  activity,
  emptyText = 'Історії користувача ще немає',
}: {
  activity: readonly AdminUserActivityItem[];
  emptyText?: string;
}) {
  if (activity.length === 0) {
    return (
      <View style={[styles.card, styles.emptyActivityCard]}>
        <Text style={styles.emptyActivityText}>{emptyText}</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      {activity.map((item, index) => (
        <UserActivityRow isFirst={index === 0} item={item} key={item.id} />
      ))}
    </View>
  );
}

function UserActivityRow({
  isFirst,
  item,
}: {
  isFirst: boolean;
  item: AdminUserActivityItem;
}) {
  return (
    <View style={[styles.activityRow, !isFirst && styles.rowDivider]}>
      <View
        style={[
          styles.activityIcon,
          item.tone === 'danger' && styles.activityIconDanger,
          item.tone === 'info' && styles.activityIconInfo,
          item.tone === 'success' && styles.activityIconSuccess,
          item.tone === 'warning' && styles.activityIconWarning,
        ]}
      >
        <Text style={styles.activityIconText}>•</Text>
      </View>
      <Text maxFontSizeMultiplier={1.15} style={styles.activityTime}>
        {item.timeLabel}
      </Text>
      <View style={styles.activityCopy}>
        <Text maxFontSizeMultiplier={1.15} style={styles.activityDescription}>
          {item.description}
        </Text>
        {item.context ? (
          <Text maxFontSizeMultiplier={1.15} style={styles.activityContext}>
            {item.context}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  activityContext: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
    marginTop: 1,
  },
  activityCopy: { flex: 1, minWidth: 0 },
  activityDescription: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  activityIcon: {
    alignItems: 'center',
    borderRadius: 10,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  activityIconDanger: { backgroundColor: colors.dangerSoft },
  activityIconInfo: { backgroundColor: colors.infoSoft },
  activityIconSuccess: { backgroundColor: colors.successSoft },
  activityIconText: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 19,
  },
  activityIconWarning: { backgroundColor: colors.warningAccentSoft },
  activityRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    minHeight: 56,
    paddingVertical: 11,
  },
  activityTime: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
    width: 82,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.borderSubtle,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    ...shadows.card,
  },
  emptyActivityCard: {
    alignItems: 'center',
    paddingVertical: 18,
  },
  emptyActivityText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  rowDivider: {
    borderTopColor: colors.divider,
    borderTopWidth: 1,
  },
});
