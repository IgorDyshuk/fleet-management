import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '@/constants/theme';
import { useFleet } from '@/state/FleetProvider';

/**
 * A route shell only. Resource details are intentionally out of scope for the
 * resources-list stage, but a card still has a valid navigation destination.
 */
export function LogistResourceDetailPlaceholder() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  const { vehicles } = useFleet();
  const vehicle = vehicles.find((candidate) => candidate.id === vehicleId);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <View style={styles.content}>
        <Pressable
          accessibilityLabel="Повернутися до ресурсів"
          accessibilityRole="button"
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Text style={styles.backLabel}>‹ Назад</Text>
        </Pressable>
        <Text style={styles.title}>{vehicle?.model ?? 'Борт'}</Text>
        <Text style={styles.subtitle}>{vehicle?.boardNumber ?? 'Ресурси'}</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Деталі борта</Text>
          <Text style={styles.cardText}>Будуть додані наступним етапом.</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  content: { flex: 1, paddingHorizontal: 18, paddingTop: 8 },
  backButton: { alignSelf: 'flex-start', paddingVertical: 8, paddingRight: 12 },
  backLabel: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  title: { marginTop: 15, color: colors.text, fontSize: 27, fontWeight: '800' },
  subtitle: { marginTop: 4, color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  card: { marginTop: 24, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 16, backgroundColor: colors.surface, padding: 18 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  cardText: { marginTop: 6, color: colors.textSecondary, fontSize: 13 },
});
