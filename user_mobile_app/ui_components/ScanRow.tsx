import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, FONTS, RADIUS, SPACING, TABULAR_NUMBERS } from '@/design_theme/theme';
import { Chip, FindingChip, StatusChip } from '@/ui_components/ui';
import { ANALYSIS_MODE_INFO, formatAgeMonths, runsFracture, xrayWarningFrom } from '@/app_logic/contract';
import { formatFullScanDate, formatShortScanDate } from '@/app_logic/format';
import type { ScanListItem } from '@/app_logic/records';

/**
 * One scan in a list, styled as the design's glass row: X-ray tile, patient code and
 * date, an outlined status pill and a chevron. Input: a ScanListItem from
 * records.listScans(), passed in by the Home and History screens. Tapping it opens
 * the result screen for that scan.
 */
export function ScanRow({ item }: { item: ScanListItem }) {
  const router = useRouter();
  const p = item.patient;
  const at = Date.parse(item.created_at);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/scan/[id]', params: { id: item.id } })}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: COLORS.surface }]}
      accessibilityRole="button"
      accessibilityLabel={`Scan ${p?.patient_code ?? ''} from ${formatFullScanDate(at)}`}>
      <View style={styles.thumb}>
        <MaterialCommunityIcons name="bone" size={24} color="#EDE9E6" />
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>{p?.patient_code || 'Patient'}</Text>
        <Text style={[styles.date, TABULAR_NUMBERS]} numberOfLines={1}>{formatShortScanDate(at)}</Text>
        <Text style={[styles.meta, TABULAR_NUMBERS]} numberOfLines={1}>
          {p ? `${formatAgeMonths(p.age_months)} · ${p.gender === 'F' ? 'Female' : 'Male'}` : 'Patient details unavailable'}
          {` · ${ANALYSIS_MODE_INFO[item.mode].title}`}
        </Text>
      </View>
      <View style={styles.pill}>
        {item.status === 'completed' && item.result && xrayWarningFrom(item.result.clinical_disclaimer) ? (
          // Checked first, so a flagged bone-age-only scan shows no bone age here either (item 1).
          <Chip label="Check this image" tone="neutral" />
        ) : item.status === 'completed' && item.result && !runsFracture(item.mode) ? (
          <Chip
            label={`Bone age ${item.result.bone_age_months != null ? formatAgeMonths(item.result.bone_age_months) : 'n/a'}`}
            tone="info"
          />
        ) : item.status === 'completed' && item.result ? (
          <FindingChip fracture={item.result.fracture_detected} confidence={item.result.confidence} short />
        ) : (
          <StatusChip status={item.status} />
        )}
      </View>
      <Ionicons name="chevron-forward" size={16} color={COLORS.textPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: SPACING.md, paddingHorizontal: 10,
    backgroundColor: COLORS.surfaceLow, borderRadius: RADIUS.xl, borderWidth: 1, borderColor: COLORS.surfaceBorder, marginBottom: SPACING.md,
  },
  thumb: { width: 52, height: 52, borderRadius: RADIUS.lg, backgroundColor: COLORS.surfaceSolid, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 3 },
  title: { fontFamily: FONTS.bold, fontSize: 15, color: COLORS.textPrimary },
  date: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textSecondary },
  meta: { fontFamily: FONTS.regular, fontSize: 11, color: COLORS.textMuted },
  pill: { maxWidth: '46%', alignItems: 'flex-end' },
});
