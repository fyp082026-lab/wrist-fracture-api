/**
 * A patient's follow-up page: their scans from oldest to newest, two of them side by side.
 *
 * FLOW: Follow-up list (follow-up/index.tsx) or a result screen's "Follow-up and compare"
 *   -> records.getPatientScans(id) -> the comparison (oldest and newest scan first; tapping a
 *   scan in the list below swaps it in) -> "Start follow-up scan" opens the scan form for this
 *   patient (scan/new.tsx?patientId=...), and the new result links back here.
 * Every finding is worded as what the AI suggested on each X-ray, never as healing or a diagnosis.
 */
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONTS, RADIUS, SPACING, TABULAR_NUMBERS } from '@/design_theme/theme';
import { Banner, Button, Card, Chip, Eyebrow, FindingChip, Header, Loading, Screen, StatusChip, styles as ui } from '@/ui_components/ui';
import { XrayView } from '@/ui_components/XrayView';
import { getPatientScans, type PatientSummary, type ScanRecord } from '@/app_logic/records';
import { changeBetween, daysBetween, defaultComparePair, gapText, pickForCompare } from '@/app_logic/followUp';
import { DEFAULT_CLINICAL_DISCLAIMER, FRACTURE_TYPE_LABELS, formatAgeMonths, isUnreliableResult, runsBoneAge, runsFracture } from '@/app_logic/contract';
import { formatShortScanDate } from '@/app_logic/format';

export default function PatientFollowUp() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<{ patient: PatientSummary; scans: ScanRecord[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pair, setPair] = useState<[number, number] | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await getPatientScans(String(id));
      setData(d);
      setPair(defaultComparePair(d.scans.length));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const startFollowUp = () => router.push({ pathname: '/scan/new', params: { patientId: String(id) } });

  if (!data) {
    return (
      <Screen>
        <Header title="Follow-up" onBack={back} />
        {error ? <Banner kind="error" message={error} /> : <Loading label="Loading scans…" />}
        {error ? <Button title="Try again" onPress={load} /> : null}
      </Screen>
    );
  }

  const { patient, scans } = data;
  const gender = patient.gender === 'F' ? 'Female' : 'Male';
  const earlier = pair ? scans[pair[0]] : null;
  const later = pair ? scans[pair[1]] : null;

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} onRefresh={refresh} refreshing={refreshing}>
      <Header title={patient.patient_code || 'Patient'} subtitle={`${gender} · ${scans.length} scan${scans.length === 1 ? '' : 's'}`} onBack={back} />
      {error ? <Banner kind="warning" message={`Could not refresh: ${error}`} /> : null}

      <Button title="Start follow-up scan" icon="add-circle-outline" onPress={startFollowUp} arrow />

      {earlier && later ? (
        <>
          <Text style={styles.section} accessibilityRole="header">Compare</Text>
          <View style={styles.compareRow}>
            <CompareColumn scan={earlier} caption="Earlier" />
            <CompareColumn scan={later} caption="Later" />
          </View>
          <Card style={styles.summary}>
            <View style={styles.gapRow}>
              <Ionicons name="time-outline" size={18} color={COLORS.primaryBright} />
              <Text style={[styles.gapText, TABULAR_NUMBERS]}>{gapText(daysBetween(earlier.created_at, later.created_at))} between these scans</Text>
            </View>
            <Text style={styles.body}>{changeBetween(earlier.result, later.result)}</Text>
            <BoneAgeChange earlier={earlier} later={later} />
          </Card>
        </>
      ) : (
        <Card style={styles.summary}>
          <Eyebrow>Compare</Eyebrow>
          <Text style={styles.body}>This patient has one scan. Start a follow-up scan to compare the two side by side.</Text>
        </Card>
      )}

      <Text style={styles.section} accessibilityRole="header">All scans, oldest to newest</Text>
      {scans.length >= 2 ? <Text style={ui.hint}>Tap a scan to put it in the comparison. The arrow opens its full result.</Text> : null}
      <View style={{ gap: SPACING.sm, marginTop: SPACING.sm }}>
        {scans.map((s, i) => (
          <TimelineRow
            key={s.id}
            scan={s}
            index={i}
            selected={pair != null && (pair[0] === i || pair[1] === i)}
            onPick={() => pair && setPair(pickForCompare(pair, i))}
            onOpen={() => router.push({ pathname: '/scan/[id]', params: { id: s.id } })}
          />
        ))}
      </View>

      <Text style={[ui.disclaimer, { marginTop: SPACING.xl }]}>{DEFAULT_CLINICAL_DISCLAIMER}</Text>
    </Screen>
  );
}

/** One side of the comparison: the X-ray with its boxes, and its key results under it. */
function CompareColumn({ scan, caption }: { scan: ScanRecord; caption: string }) {
  const r = scan.result;
  const unreliable = isUnreliableResult(r);
  const showBoxes = r != null && runsFracture(r.analysis_mode) && !unreliable;
  return (
    <View style={styles.column} accessible accessibilityLabel={`${caption} scan, ${formatShortScanDate(Date.parse(scan.created_at))}`}>
      <Eyebrow>{caption}</Eyebrow>
      <Text style={[styles.date, TABULAR_NUMBERS]} numberOfLines={1}>{formatShortScanDate(Date.parse(scan.created_at))}</Text>
      <View style={styles.xray}>
        <XrayView uri={scan.imageUrl} detections={showBoxes ? r.detections : []} />
      </View>
      <Text style={[styles.small, TABULAR_NUMBERS]}>Age {scan.patient ? formatAgeMonths(scan.patient.age_months) : 'unknown'}</Text>
      {scan.status !== 'completed' || !r ? (
        <StatusChip status={scan.status} />
      ) : unreliable ? (
        <Chip label="Check this image" tone="neutral" />
      ) : runsFracture(r.analysis_mode) ? (
        <>
          <FindingChip fracture={r.fracture_detected} confidence={r.confidence} short />
          {r.fracture_detected ? (
            <Text style={[styles.small, TABULAR_NUMBERS]}>
              {r.detections.length} region{r.detections.length === 1 ? '' : 's'} · top {r.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'n/a'}
            </Text>
          ) : null}
          {r.fracture_detected && r.fracture_type ? (
            <Text style={styles.small} numberOfLines={2}>Type (AI estimate): {FRACTURE_TYPE_LABELS[r.fracture_type]}</Text>
          ) : null}
        </>
      ) : (
        <Text style={styles.small}>Fracture check not run</Text>
      )}
      {r && runsBoneAge(r.analysis_mode) && !unreliable ? (
        <Text style={[styles.small, TABULAR_NUMBERS]}>Bone age {r.bone_age_months != null ? formatAgeMonths(r.bone_age_months) : 'n/a'}</Text>
      ) : null}
    </View>
  );
}

/** Bone age at both scans next to the real age at both, when both scans have an estimate. */
function BoneAgeChange({ earlier, later }: { earlier: ScanRecord; later: ScanRecord }) {
  const a = earlier.result;
  const b = later.result;
  if (!a || !b || a.bone_age_months == null || b.bone_age_months == null || isUnreliableResult(a) || isUnreliableResult(b)) return null;
  const boneChange = Math.round(b.bone_age_months - a.bone_age_months);
  const realChange = earlier.patient && later.patient ? Math.round(later.patient.age_months - earlier.patient.age_months) : null;
  const sign = (m: number) => (m === 0 ? 'no change' : `${m > 0 ? '+' : '−'}${formatAgeMonths(Math.abs(m))}`);
  return (
    <Text style={[styles.body, TABULAR_NUMBERS]}>
      Bone age {formatAgeMonths(a.bone_age_months)} → {formatAgeMonths(b.bone_age_months)} ({sign(boneChange)})
      {realChange != null ? `; age entered ${sign(realChange)}` : ''}.
    </Text>
  );
}

/** One scan in the oldest-to-newest list. Tapping it puts it in the comparison; the arrow opens it. */
function TimelineRow({ scan, index, selected, onPick, onOpen }: {
  scan: ScanRecord; index: number; selected: boolean; onPick: () => void; onOpen: () => void;
}) {
  const r = scan.result;
  const when = formatShortScanDate(Date.parse(scan.created_at));
  return (
    <View style={[styles.tRow, selected && styles.tRowOn]}>
      <Pressable
        onPress={onPick}
        style={styles.tMain}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`Scan ${index + 1}, ${when}${selected ? ', in the comparison' : ''}`}>
        <View style={[styles.dot, selected && styles.dotOn]}>
          <Text style={styles.dotText}>{index + 1}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.tDate, TABULAR_NUMBERS]}>{when}</Text>
          <Text style={[styles.small, TABULAR_NUMBERS]} numberOfLines={1}>
            Age {scan.patient ? formatAgeMonths(scan.patient.age_months) : 'unknown'}
            {r && runsBoneAge(r.analysis_mode) && r.bone_age_months != null && !isUnreliableResult(r) ? ` · bone age ${formatAgeMonths(r.bone_age_months)}` : ''}
          </Text>
        </View>
        <View style={{ maxWidth: '45%' }}>
          {scan.status === 'completed' && r && isUnreliableResult(r) ? (
            <Chip label="Check this image" tone="neutral" />
          ) : scan.status === 'completed' && r && runsFracture(r.analysis_mode) ? (
            <FindingChip fracture={r.fracture_detected} confidence={r.confidence} short />
          ) : (
            <StatusChip status={scan.status} />
          )}
        </View>
      </Pressable>
      <Pressable onPress={onOpen} hitSlop={8} style={styles.open} accessibilityRole="button" accessibilityLabel={`Open the result of scan ${index + 1}`}>
        <Ionicons name="chevron-forward" size={18} color={COLORS.textPrimary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { fontFamily: FONTS.semibold, fontSize: 17, color: COLORS.textPrimary, marginTop: SPACING.xl, marginBottom: SPACING.sm },
  compareRow: { flexDirection: 'row', gap: SPACING.sm },
  column: {
    flex: 1, gap: 6, padding: SPACING.sm, borderRadius: RADIUS.xl, borderWidth: 1,
    borderColor: COLORS.surfaceBorder, backgroundColor: COLORS.surfaceLow,
  },
  date: { fontFamily: FONTS.semibold, fontSize: 13, color: COLORS.textPrimary },
  xray: { borderRadius: RADIUS.lg, overflow: 'hidden' },
  small: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 17, color: COLORS.textSecondary },
  summary: { marginTop: SPACING.md, gap: SPACING.sm, borderRadius: RADIUS.xl },
  gapRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  gapText: { fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.textPrimary },
  body: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: COLORS.textPrimary },
  tRow: {
    flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.xl, borderWidth: 1,
    borderColor: COLORS.surfaceBorder, backgroundColor: COLORS.surfaceLow,
  },
  tRowOn: { borderColor: COLORS.primaryBright, backgroundColor: COLORS.primaryMutedBg },
  tMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.md },
  dot: {
    width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: COLORS.surfaceBorderHigh, backgroundColor: COLORS.surfaceLowest,
  },
  dotOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  dotText: { fontFamily: FONTS.bold, fontSize: 13, color: COLORS.textPrimary },
  tDate: { fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.textPrimary },
  open: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.lg },
});
