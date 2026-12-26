import { StyleSheet, View } from 'react-native';
import { BLOBS, COLORS } from '@/design_theme/theme';

/**
 * The background drawn behind every screen: a night-blue to warm-grey gradient with
 * three soft circles (one blue, two grey), as in the design files. Drawn with plain
 * Views, so it needs no gradient or blur library. It never takes touches.
 * Used by Screen in ui_components/ui.tsx.
 */

// Gradient stops from the design: #010C1A at the top, #1B1F25 halfway, #353433 at the bottom.
const STOPS: [number, [number, number, number]][] = [
  [0, [1, 12, 26]],
  [0.5, [27, 31, 37]],
  [1, [53, 52, 51]],
];
const BANDS = 24;

/** Colour at position t (0 = top, 1 = bottom) between the stops. */
function colourAt(t: number): string {
  for (let i = 1; i < STOPS.length; i++) {
    const [p1, c1] = STOPS[i];
    const [p0, c0] = STOPS[i - 1];
    if (t <= p1) {
      const k = (t - p0) / (p1 - p0);
      const mix = c0.map((v, j) => Math.round(v + (c1[j] - v) * k));
      return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
    }
  }
  return COLORS.backgroundBottom;
}

const BAND_COLOURS = Array.from({ length: BANDS }, (_, i) => colourAt((i + 0.5) / BANDS));

export function Backdrop() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
      <View style={StyleSheet.absoluteFill}>
        {BAND_COLOURS.map((c, i) => (
          <View key={i} style={{ flex: 1, backgroundColor: c }} />
        ))}
      </View>
      <View style={[styles.blob, styles.blue]} />
      <View style={[styles.blob, styles.left]} />
      <View style={[styles.blob, styles.bottom]} />
    </View>
  );
}

const styles = StyleSheet.create({
  blob: { position: 'absolute', borderRadius: 9999 },
  blue: { width: 320, height: 320, top: -130, right: -110, backgroundColor: BLOBS.blue },
  left: { width: 270, height: 270, top: '44%', left: -175, backgroundColor: BLOBS.greyDark },
  bottom: { width: 300, height: 300, bottom: -110, right: -95, backgroundColor: BLOBS.greyLight },
});
