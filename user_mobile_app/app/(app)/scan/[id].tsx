/**
 * Result screen for one scan. The scan id comes from the route (/scan/<id>).
 *
 * FLOW: records.getScanRecord(id) reads the scan, patient, saved AI result and a
 * temporary image link from Supabase -> <XrayView /> draws the X-ray with the
 * fracture boxes -> the cards show the fracture finding and the bone age.
 * Opened by the scan form after an analysis and by tapping a row in History / Home.
 * While the server is still working, it re-reads the record every 5 seconds.
 */
import { useCallback, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { COLORS, FONTS, RADIUS, SPACING, TABULAR_NUMBERS } from '@/design_theme/theme';
import { Banner, Button, Card, Chip, Eyebrow, Header, Loading, Row, Screen, StatusChip, findingLook, styles as ui } from '@/ui_components/ui';
import { XrayView } from '@/ui_components/XrayView';
import {
  ANALYSIS_MODE_INFO,
  DEFAULT_CLINICAL_DISCLAIMER,
  bandEvidence,
  BONE_AGE_RANGE_NOTE,
  UNRELIABLE_RESULT_TEXT,
  boneAgeRange,
  formatAgeMonths,
  isUnreliableResult,
  runsBoneAge,
  runsFracture,
  fractureTypeText,
  xrayWarningFrom,
} from '@/app_logic/contract';
import { formatFullScanDate } from '@/app_logic/format';
import { getScanRecord, type ScanRecord } from '@/app_logic/records';
import { deleteScan } from '@/app_logic/deletion';
import { canMakeReport } from '@/app_logic/report';
import { shareScanReport } from '@/app_logic/reportExport';

const POLL_MS = 5000;

export default function ScanResult() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [record, setRecord] = useState<ScanRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Read the record from Supabase and keep either the record or the error message.
  const load = useCallback(async () => {
    try {
      setRecord(await getScanRecord(String(id)));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  // Reload on focus, and keep polling while the server is still working on it.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  const pending = record?.status === 'uploaded' || record?.status === 'analyzing';
  useFocusEffect(
    useCallback(() => {
      if (!pending) return;
      const t = setInterval(load, POLL_MS);
      return () => clearInterval(t);
    }, [pending, load])
  );

  const [deleting, setDeleting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // One tap: makes the PDF report of this result and opens the share sheet (save to Files, send...).
  const saveReport = async () => {
    if (!record) return;
    setReporting(true);
    setReportError(null);
    try {
      await shareScanReport(record);
    } catch (e) {
      setReportError((e as Error).message);
    } finally {
      setReporting(false);
    }
  };

  // Deletes this scan (image, result and record) after asking, then goes to History.
  const doDelete = async () => {
    setDeleting(true);
    try {
      await deleteScan(String(id));
      router.replace('/history');
    } catch (e) {
      setDeleting(false);
      setError((e as Error).message);
    }
  };
  const confirmDelete = () => {
    const text = 'The X-ray, its AI result and the scan record will be removed. This cannot be undone.';
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(`Delete this scan? ${text}`)) doDelete();
      return;
    }
    Alert.alert('Delete this scan?', text, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: doDelete },
    ]);
  };

  // Back goes to the previous screen, or Home when this screen was opened directly.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  if (!record) {
    return (
      <Screen>
        <Header title="Scan result" onBack={back} />
        {error ? <Banner kind="error" message={error} /> : <Loading label="Loading result…" />}
        {error ? <Button title="Try again" onPress={load} /> : null}
      </Screen>
    );
  }

  // r = the saved AI result, p = the patient; ageDiff = estimated bone age minus real age (months).
  const r = record.result;
  const p = record.patient;
  const boneAge = r?.bone_age_months;
  const xrayWarning = xrayWarningFrom(r?.clinical_disclaimer);
  // A flagged image hides every model output, bone age included (test report item 1).
  const unreliable = isUnreliableResult(r);
  const ageDiff = boneAge != null && p ? Math.round(boneAge - p.age_months) : null;

  const finding = r ? findingLook(r.fracture_detected, r.confidence) : null;
  const when = formatFullScanDate(Date.parse(record.created_at));

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} onRefresh={load} refreshing={false}>
      <Header title="Scan result" subtitle={p?.patient_code ? `${p.patient_code} · ${when}` : when} onBack={back} />
      {error ? <Banner kind="warning" message={`Could not refresh: ${error}`} /> : null}

      <Card style={styles.imageCard}>
        <XrayView uri={record.imageUrl} detections={r?.detections ?? []} />
      </Card>

      {record.status === 'completed' && r ? (
        <>
          <Card style={styles.section}>
            <Eyebrow>Fracture detection · {ANALYSIS_MODE_INFO.fracture.model}</Eyebrow>
            {runsFracture(r.analysis_mode) ? (
              <>
                {xrayWarning ? (
                  <>
                    <Banner kind="warning" message={`Check this image. ${xrayWarning}`} />
                    <Chip label="Check this image" tone="neutral" />
                    <Text style={ui.body}>{UNRELIABLE_RESULT_TEXT}</Text>
                  </>
                ) : (
                  <>
                    {finding ? (
                      <Text style={[styles.headline, { color: COLORS.status[finding.tone].text }]} accessibilityRole="header">{finding.label}</Text>
                    ) : null}
                    <Text style={styles.text}>
                      {r.fracture_detected
                        ? `The model suggests ${r.detections.length} possible fracture region${r.detections.length === 1 ? '' : 's'}, highlighted on the image.`
                        : 'The model did not suggest a fracture on this image.'}
                    </Text>
                    <Text style={[styles.strong, TABULAR_NUMBERS]}>
                      Top confidence {r.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'not available'}
                    </Text>
                    {bandEvidence(r.fracture_detected, r.confidence) ? (
                      <Text style={styles.small}>{bandEvidence(r.fracture_detected, r.confidence)}</Text>
                    ) : null}
                    {fractureTypeText(r.fracture_type, r.fracture_detected) ? (
                      <Text style={[styles.small, styles.smallStrong]}>{fractureTypeText(r.fracture_type, r.fracture_detected)}</Text>
                    ) : null}
                  </>
                )}
              </>
            ) : (
              <NotRun />
            )}
          </Card>

          <Card style={styles.section}>
            <Eyebrow>Bone age · {ANALYSIS_MODE_INFO.bone_age.model}</Eyebrow>
            {runsBoneAge(r.analysis_mode) && unreliable ? (
              <Text style={styles.text}>{UNRELIABLE_RESULT_TEXT}</Text>
            ) : runsBoneAge(r.analysis_mode) ? (
              <>
                <View style={styles.figures}>
                  <Figure value={boneAge != null ? formatAgeMonths(boneAge) : 'N/A'} label="Estimated bone age" />
                  <Figure value={p ? formatAgeMonths(p.age_months) : 'Unknown'} label="Actual age" />
                  <Figure value={p ? (p.gender === 'F' ? 'Female' : 'Male') : 'Unknown'} label="Gender" />
                </View>
                {boneAge != null ? (
                  <Row label="Likely range" value={`${formatAgeMonths(boneAgeRange(boneAge).low)} – ${formatAgeMonths(boneAgeRange(boneAge).high)}`} />
                ) : null}
                {ageDiff != null ? (
                  <Row label="Bone age vs. actual age" value={ageDiff === 0 ? 'Same' : `${ageDiff > 0 ? '+' : '−'}${formatAgeMonths(Math.abs(ageDiff))}`} />
                ) : null}
                {boneAge != null ? <Text style={ui.hint}>{BONE_AGE_RANGE_NOTE}</Text> : null}
              </>
            ) : (
              <NotRun />
            )}
          </Card>
        </>
      ) : (
        <Card style={styles.section}>
          <Eyebrow>{ANALYSIS_MODE_INFO[record.mode].title}</Eyebrow>
          {record.status === 'completed' ? (
            <>
              <StatusChip status="completed" />
              <Text style={styles.text}>
                {record.resultUnreadable
                  ? 'The analysis finished and was saved, but this result could not be displayed. Pull down to retry; if it persists, contact the administrator.'
                  : 'The analysis finished, but its result is not available yet. Pull down to refresh.'}
              </Text>
            </>
          ) : record.status === 'failed' ? (
            <>
              <StatusChip status="failed" />
              <Text style={styles.text}>The analysis did not complete. Start a new scan with this X-ray to try again.</Text>
            </>
          ) : record.status === 'not_analysed' ? (
            <>
              <StatusChip status="not_analysed" />
              <Text style={styles.text}>
                This scan was never picked up by the analysis server (the upload or the request was dropped). Start a new scan with this X-ray to try again.
              </Text>
            </>
          ) : (
            <>
              <StatusChip status={record.status} />
              <Text style={styles.text}>The server is still working on this scan. This page updates automatically.</Text>
            </>
          )}
        </Card>
      )}

      <Card style={styles.section}>
        <Eyebrow>Patient</Eyebrow>
        <Row label="Patient code" value={p?.patient_code || 'None'} />
        <Row label="Age" value={p ? formatAgeMonths(p.age_months) : 'Unknown'} />
        <Row label="Gender" value={p ? (p.gender === 'F' ? 'Female' : 'Male') : 'Unknown'} />
      </Card>

      <View style={{ marginTop: SPACING.base }}>
        <Banner kind="warning" message={r?.clinical_disclaimer || DEFAULT_CLINICAL_DISCLAIMER} />
      </View>

      {reportError ? <Banner kind="error" message={reportError} onDismiss={() => setReportError(null)} /> : null}
      {canMakeReport(record) ? (
        <Button
          title={reporting ? 'Making the PDF…' : 'Save PDF report'}
          variant="secondary"
          icon="document-text-outline"
          onPress={saveReport}
          loading={reporting}
          style={{ marginBottom: SPACING.md }}
        />
      ) : null}

      {p ? (
        <Button
          title="Follow-up and compare"
          variant="secondary"
          icon="git-compare-outline"
          onPress={() => router.push({ pathname: '/patient/[id]', params: { id: p.id } })}
          style={{ marginBottom: SPACING.md }}
        />
      ) : null}

      <View style={styles.actions}>
        <Button title="Back to home" variant="secondary" icon="home-outline" onPress={() => router.replace('/home')} style={{ flex: 1, paddingHorizontal: SPACING.md }} />
        <Button title="New scan" onPress={() => router.replace('/scan/new')} arrow style={{ flex: 1, paddingRight: SPACING.xxxl }} />
      </View>
      {pending ? null : (
        <Button title="Delete scan" variant="danger" icon="trash-outline" onPress={confirmDelete} loading={deleting} style={{ marginTop: SPACING.md }} />
      )}
    </Screen>
  );
}

/** One big figure with its caption in the bone age card (e.g. "9y 0m / Estimated bone age"). */
function Figure({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.figure, TABULAR_NUMBERS]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

/** Text shown in a card when that model was not chosen for this scan. */
function NotRun() {
  return <Text style={ui.body}>Not run for this scan. Choose this option on a new scan to include it.</Text>;
}

const styles = StyleSheet.create({
  imageCard: { padding: SPACING.sm, borderRadius: RADIUS.xl },
  section: { marginTop: SPACING.base, gap: SPACING.sm, borderRadius: RADIUS.xl },
  headline: { fontFamily: FONTS.bold, fontSize: 24, letterSpacing: -0.3 },
  text: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: COLORS.textPrimary },
  strong: { fontFamily: FONTS.bold, fontSize: 14, color: COLORS.textPrimary, marginTop: SPACING.xs },
  small: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 17, color: COLORS.textPrimary },
  smallStrong: { fontFamily: FONTS.semibold },
  figures: { flexDirection: 'row', gap: SPACING.md, marginVertical: SPACING.xs },
  figure: { fontFamily: FONTS.bold, fontSize: 22, color: COLORS.textPrimary },
  figureLabel: { fontFamily: FONTS.regular, fontSize: 11, color: COLORS.textSecondary },
  actions: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.xs },
});
