import { SymbolView } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

import type { AdminRecentEvent } from './adminOverviewModel';

const recentAccent = {
  blue: { iconBackground: colors.infoSoft, main: colors.info },
  green: { iconBackground: colors.successSoft, main: colors.success },
  orange: { iconBackground: colors.warningAccentSoft, main: colors.warningAccent },
} as const;

export function AdminRecentEventRow({
  event,
  isLast,
}: {
  event: AdminRecentEvent;
  isLast: boolean;
}) {
  const accent = recentAccent[event.accent];

  return (
    <View
      accessibilityLabel={`${event.title}. ${event.description}. ${event.time}.`}
      accessible
      style={[styles.recentRow, !isLast && styles.rowDivider]}
    >
      <View style={[styles.recentIcon, { backgroundColor: accent.iconBackground }]}>
        <SymbolView
          fallback={<Text style={[styles.recentFallback, { color: accent.main }]}>{event.fallback}</Text>}
          name={event.icon}
          size={22}
          tintColor={accent.main}
        />
      </View>
      <View style={styles.eventCopy}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventTitle}>
          {event.title}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.eventDescription}>
          {event.description}
        </Text>
      </View>
      <Text maxFontSizeMultiplier={1.1} style={styles.recentTime}>
        {event.time}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  recentRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  recentIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  recentFallback: { fontSize: 17, fontWeight: '800' },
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
  recentTime: {
    alignSelf: 'flex-start',
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
});
