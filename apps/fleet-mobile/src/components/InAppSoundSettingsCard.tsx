import { SymbolView } from 'expo-symbols';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { colors } from '@/constants/theme';
import { useInAppSound } from '@/state/InAppSoundProvider';

export function InAppSoundSettingsCard() {
  const { isReady, setSoundEnabled, soundEnabled } = useInAppSound();

  return (
    <View style={styles.card}>
      <View style={styles.icon}>
        <SymbolView
          fallback={<Text style={styles.iconFallback}>♪</Text>}
          name={{
            android: soundEnabled ? 'volume_up' : 'volume_off',
            ios: soundEnabled ? 'speaker.wave.2.fill' : 'speaker.slash.fill',
            web: soundEnabled ? 'volume_up' : 'volume_off',
          }}
          size={20}
          tintColor={colors.primary}
        />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>Звуки у застосунку</Text>
        <Text style={styles.description}>
          {soundEnabled
            ? 'Увімкнено для сповіщень і термінових призначень.'
            : 'Звукові сигнали у застосунку вимкнено.'}
        </Text>
      </View>
      <Switch
        accessibilityLabel="Звуки у застосунку"
        accessibilityRole="switch"
        disabled={!isReady}
        ios_backgroundColor={colors.borderStrong}
        onValueChange={setSoundEnabled}
        thumbColor={colors.surface}
        trackColor={{ false: colors.borderStrong, true: colors.success }}
        value={soundEnabled}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    padding: 14,
  },
  icon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
  },
  iconFallback: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  copy: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 14, fontWeight: '800', lineHeight: 19 },
  description: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
});
