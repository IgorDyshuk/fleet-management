import { SymbolView } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

interface AttentionFooterProps {
  message: string;
}

/** Shared warning footer used by vehicle candidates and attention order cards. */
export function AttentionFooter({ message }: AttentionFooterProps) {
  return (
    <View style={styles.footer}>
      <SymbolView
        name={{ android: 'warning_amber', ios: 'exclamationmark.triangle', web: 'warning' }}
        size={17}
        tintColor={colors.attentionAccent}
      />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    alignItems: 'center',
    backgroundColor: colors.warningAccentSoft,
    borderTopColor: colors.warningAccentSoft,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  text: {
    color: colors.attentionAccent,
    flex: 1,
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 14,
  },
});
