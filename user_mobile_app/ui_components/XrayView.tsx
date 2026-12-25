import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONTS, RADIUS } from '@/design_theme/theme';
import type { Detection } from '@/app_logic/contract';

/**
 * X-ray with the server's normalized boxes drawn on top (aspect ratio preserved).
 *
 * Input: the image link and the detections of a saved result, passed in by the
 * result screen (app/(app)/scan/[id].tsx). Each box is [x1, y1, x2, y2] as fractions
 * of the image, so it is placed with percentages and fits any screen size.
 */
export function XrayView({ uri, detections = [] }: { uri: string | null; detections?: Detection[] }) {
  const [ratio, setRatio] = useState(3 / 4);
  const [failed, setFailed] = useState(false);

  if (!uri || failed) {
    return (
      <View style={[styles.frame, styles.placeholder]}>
        <Ionicons name="image-outline" size={32} color={COLORS.textMuted} />
        <Text style={styles.placeholderText}>Image not available</Text>
      </View>
    );
  }

  return (
    <View style={[styles.frame, { aspectRatio: ratio }]} accessibilityLabel={`Wrist X-ray with ${detections.length} highlighted region(s)`}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        contentFit="fill"
        onLoad={(e) => e.source.width && e.source.height && setRatio(e.source.width / e.source.height)}
        onError={() => setFailed(true)}
      />
      {detections.map((d, i) => {
        const [x1, y1, x2, y2] = d.box_normalized;
        return (
          <View
            key={i}
            style={[styles.box, { left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }]}>
            {/* Neighbouring boxes alternate above and below so their labels do not overlap. */}
            <Text numberOfLines={1} style={[styles.boxLabel, i % 2 ? styles.labelBelow : styles.labelAbove]}>{Math.round(d.confidence * 100)}%</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: COLORS.imageWell },
  placeholder: { aspectRatio: 4 / 3, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.surfaceLowest },
  placeholderText: { fontFamily: FONTS.medium, color: COLORS.textMuted, fontSize: 13 },
  box: { position: 'absolute', borderWidth: 2.5, borderColor: COLORS.status.fracture.primary, borderRadius: 6, backgroundColor: 'rgba(255, 138, 128, 0.10)' },
  boxLabel: {
    // Fixed width: a label sized by its box would wrap to one character per line on small boxes.
    position: 'absolute', left: -2, width: 40, textAlign: 'center', backgroundColor: COLORS.status.fracture.primary, color: COLORS.backgroundTop,
    fontFamily: FONTS.semibold, fontSize: 11, borderRadius: 4, overflow: 'hidden',
  },
  labelAbove: { top: -20 },
  labelBelow: { bottom: -20 },
});
