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
import { SPACING } from '@/design_theme/theme';
import { Banner, Button, Card, Chip, FindingChip, Header, Loading, Row, Screen, StatusChip, styles as ui } from '@/ui_components/ui';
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

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} onRefresh={load} refreshing={false}>
      <Header title="Scan result" subtitle={formatFullScanDate(Date.parse(record.created_at))} onBack={back} />
      {error ? <Banner kind="warning" message={`Could not refresh: ${error}`} /> : null}

      <XrayView uri={record.imageUrl} detections={r?.detections ?? []} />

      {record.status === 'completed' && r ? (
        <>
          <Card style={styles.section}>
            <Text style={ui.label}>FRACTURE DETECTION · {ANALYSIS_MODE_INFO.fracture.model.toUpperCase()}</Text>
            {runsFracture(r.analysis_mode) ? (
              <>
                {xrayWarning ? (
                  <>
                    <Banner kind="warning" message={`Check this image. ${xrayWarning}`} />
                    <Chip label="Check this image" icon="alert-circle-outline" tone="neutral" />
                    <Text style={ui.body}>{UNRELIABLE_RESULT_TEXT}</Text>
                  </>
                ) : (
                  <>
                    <FindingChip fracture={r.fracture_detected} confidence={r.confidence} />
                    <Text style={ui.body}>
                      {r.fracture_detected
                        ? `The model suggests ${r.detections.length} possible fracture region${r.detections.length === 1 ? '' : 's'}, highlighted on the image.`
                        : 'The model did not suggest a fracture on this image.'}
                    </Text>
                    {bandEvidence(r.fracture_detected, r.confidence) ? (
                      <Text style={ui.body}>{bandEvidence(r.fracture_detected, r.confidence)}</Text>
                    ) : null}
                    {fractureTypeText(r.fracture_type, r.fracture_detected) ? (
                      <Text style={ui.body}>{fractureTypeText(r.fracture_type, r.fracture_detected)}</Text>
                    ) : null}
                  </>
                )}
                {xrayWarning ? null : <Row label="Top confidence" value={r.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'Not available'} />}
              </>
            ) : (
              <NotRun />
            )}
          </Card>

          <Card style={styles.section}>
            <Text style={ui.label}>BONE AGE · {ANALYSIS_MODE_INFO.bone_age.model.toUpperCase()}</Text>
            {runsBoneAge(r.analysis_mode) && unreliable ? (
              <Text style={ui.body}>{UNRELIABLE_RESULT_TEXT}</Text>
            ) : runsBoneAge(r.analysis_mode) ? (
              <>
                <Row label="Estimated bone age" value={boneAge != null ? formatAgeMonths(boneAge) : 'Not available'} />
                {boneAge != null ? (
                  <Row label="Likely range" value={`${formatAgeMonths(boneAgeRange(boneAge).low)} – ${formatAgeMonths(boneAgeRange(boneAge).high)}`} />
                ) : null}
                <Row label="Actual age" value={p ? formatAgeMonths(p.age_months) : 'Unknown'} />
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
          <Text style={ui.label}>{ANALYSIS_MODE_INFO[record.mode].title.toUpperCase()}</Text>
          {record.status === 'completed' ? (
            <>
              <StatusChip status="completed" />
              <Text style={ui.body}>
                {record.resultUnreadable
                  ? 'The analysis finished and was saved, but this result could not be displayed. Pull down to retry; if it persists, contact the administrator.'
                  : 'The analysis finished, but its result is not available yet. Pull down to refresh.'}
              </Text>
            </>
          ) : record.status === 'failed' ? (
            <>
              <StatusChip status="failed" />
              <Text style={ui.body}>The analysis did not complete. Start a new scan with this X-ray to try again.</Text>
            </>
          ) : record.status === 'not_analysed' ? (
            <>
              <StatusChip status="not_analysed" />
              <Text style={ui.body}>
                This scan was never picked up by the analysis server (the upload or the request was dropped). Start a new scan with this X-ray to try again.
              </Text>
            </>
          ) : (
            <>
              <StatusChip status={record.status} />
              <Text style={ui.body}>The server is still working on this scan. This page updates automatically.</Text>
            </>
          )}
        </Card>
      )}

      <Card style={{ marginTop: SPACING.base, marginBottom: SPACING.lg }}>
        <Row label="Patient code" value={p?.patient_code || 'None'} />
        <Row label="Age" value={p ? formatAgeMonths(p.age_months) : 'Unknown'} />
        <Row label="Gender" value={p ? (p.gender === 'F' ? 'Female' : 'Male') : 'Unknown'} />
      </Card>

      <View style={{ gap: SPACING.sm }}>
        <Button title="New scan" icon="add-circle-outline" onPress={() => router.replace('/scan/new')} />
        <Button title="Back to home" variant="secondary" onPress={() => router.replace('/home')} />
        {pending ? null : <Button title="Delete scan" variant="danger" icon="trash-outline" onPress={confirmDelete} loading={deleting} />}
      </View>
      <Text style={[ui.disclaimer, { marginTop: SPACING.lg }]}>{r?.clinical_disclaimer || DEFAULT_CLINICAL_DISCLAIMER}</Text>
    </Screen>
  );
}

/** Text shown in a card when that model was not chosen for this scan. */
function NotRun() {
  return <Text style={ui.body}>Not run for this scan. Choose this option on a new scan to include it.</Text>;
}

const styles = StyleSheet.create({
  section: { marginTop: SPACING.base, gap: SPACING.sm },
});
