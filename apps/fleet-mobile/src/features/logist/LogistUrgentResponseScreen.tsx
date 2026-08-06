import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/constants/theme';

export function LogistUrgentResponseScreen() {
  return <SafeAreaView style={styles.safeArea}><View style={styles.page}><View style={styles.card}><SymbolView name={{ android: 'schedule', ios: 'clock', web: 'schedule' }} size={34} tintColor={colors.attentionAccent} /><Text style={styles.title}>Час очікування минув</Text><Text style={styles.copy}>Водій не підтвердив готовність. Замовлення повернуто в чергу логіста.</Text><Pressable accessibilityLabel="До черги" onPress={() => router.dismissTo('/(app)/logist')} style={styles.button}><Text style={styles.buttonText}>До черги</Text></Pressable></View></View></SafeAreaView>;
}
const styles = StyleSheet.create({ safeArea: { flex: 1, backgroundColor: colors.canvas }, page: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 20 }, card: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18, gap: 12, padding: 24, width: '100%' }, title: { color: colors.primary, fontSize: 21, fontWeight: '800', textAlign: 'center' }, copy: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' }, button: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 12, justifyContent: 'center', marginTop: 6, minHeight: 48, width: '100%' }, buttonText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' } });
