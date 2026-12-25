import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { COLORS } from '@/design_theme/theme';

const ART = require('../assets/images/brand-mark.jpg');

/**
 * The app's illustration (hand X-ray on blue) in a rounded tile, as on the design's
 * Welcome, Sign in and Home screens. Purely decorative for screen readers.
 */
export function BrandMark({ size = 84 }: { size?: number }) {
  return (
    <View
      style={[styles.tile, { width: size, height: size, borderRadius: size * 0.26 }]}
      accessible={false}
      importantForAccessibility="no-hide-descendants">
      <Image source={ART} style={StyleSheet.absoluteFill} contentFit="cover" />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { overflow: 'hidden', backgroundColor: COLORS.primaryContainer, alignSelf: 'center' },
});
