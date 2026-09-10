import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

export function ProjectFleetBrand({ subtitle }: { subtitle: string }) {
  return (
    <View style={styles.container}>
      <View style={styles.logoFrame}>
        <Image
          accessibilityLabel="R.I.P Fleet"
          contentFit="contain"
          source={require('../../../../assets/images/rip-brand.png')}
          style={styles.logo}
        />
      </View>
      <Text style={styles.subtitle}>{subtitle}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  logoFrame: {
    width: 160,
    height: 82,
  },
  logo: {
    width: '100%',
    height: '100%',
  },
  subtitle: {
    maxWidth: 310,
    marginTop: 14,
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
});
