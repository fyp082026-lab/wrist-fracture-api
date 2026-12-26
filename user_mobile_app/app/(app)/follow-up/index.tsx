/**
 * Follow-up scan: choose the patient.
 *
 * FLOW: Home "Follow-up scan" -> this list (records.listPatients(): every patient with at least
 *   one scan, most recently scanned first) -> tap a patient -> their follow-up page
 *   (patient/[id].tsx), which compares their scans and starts a follow-up scan for them.
 * A brand-new patient starts from "Start new scan" instead, which makes a new patient code.
 */
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS, FONTS, RADIUS, SPACING, TABULAR_NUMBERS } from '@/design_theme/theme';
import { Banner, Button, EmptyState, Header, Loading, Screen, TextField } from '@/ui_components/ui';
import { listPatients } from '@/app_logic/records';
import { matchesPatientSearch, type PatientOverview } from '@/app_logic/followUp';
import { formatAgeMonths } from '@/app_logic/contract';
import { formatShortScanDate } from '@/app_logic/format';

export default function FollowUpPatients() {
  const router = useRouter();
  const [patients, setPatients] = useState<PatientOverview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      setPatients(await listPatients());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const shown = (patients ?? []).filter((p) => matchesPatientSearch(p, query));

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} onRefresh={refresh} refreshing={refreshing}>
      <Header title="Follow-up scan" subtitle="Choose the patient" onBack={back} />
      <Text style={styles.lead}>
        Pick the patient to scan again. Their scans are kept together, so you can compare them from oldest to newest.
      </Text>
      {error ? <Banner kind="error" message={error} /> : null}
      {patients && patients.length > 0 ? (
        <TextField label="Search patients" hideLabel icon="search-outline" placeholder="Patient code" value={query} onChangeText={setQuery} autoCapitalize="characters" autoCorrect={false} />
      ) : null}
      {!patients && !error ? <Loading label="Loading patients…" /> : null}
      {patients && patients.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title="No patients yet"
          body="A follow-up needs an earlier scan. Start a new scan first."
          action={<Button title="Start new scan" size="small" onPress={() => router.replace('/scan/new')} style={{ alignSelf: 'center', marginTop: SPACING.sm }} />}
        />
      ) : null}
      {patients && patients.length > 0 && shown.length === 0 ? (
        <Text style={styles.lead}>{`No patient code matches "${query}".`}</Text>
      ) : null}
      {shown.map((p) => (
        <PatientRow key={p.id} patient={p} onPress={() => router.push({ pathname: '/patient/[id]', params: { id: p.id } })} />
      ))}
    </Screen>
  );
}

/** One patient: code, gender and age at the last scan, how many scans and when the last was. */
function PatientRow({ patient: p, onPress }: { patient: PatientOverview; onPress: () => void }) {
  const gender = p.gender === 'F' ? 'Female' : 'Male';
  const scans = `${p.scanCount} scan${p.scanCount === 1 ? '' : 's'}`;
  const last = formatShortScanDate(Date.parse(p.lastScanAt));
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: COLORS.surface }]}
      accessibilityRole="button"
      accessibilityLabel={`Patient ${p.patient_code ?? ''}, ${gender}, ${scans}, last scan ${last}`}>
      <View style={styles.thumb}>
        <MaterialCommunityIcons name="account-outline" size={26} color="#EDE9E6" />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.title} numberOfLines={1}>{p.patient_code || 'Patient'}</Text>
        <Text style={[styles.meta, TABULAR_NUMBERS]} numberOfLines={1}>{`${gender} · ${formatAgeMonths(p.latestAgeMonths)} at last scan`}</Text>
        <Text style={[styles.meta, TABULAR_NUMBERS]} numberOfLines={1}>{`${scans} · last ${last}`}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={COLORS.textPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  lead: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: COLORS.textSecondary, marginBottom: SPACING.base },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: SPACING.md, paddingHorizontal: 10,
    backgroundColor: COLORS.surfaceLow, borderRadius: RADIUS.xl, borderWidth: 1, borderColor: COLORS.surfaceBorder, marginBottom: SPACING.md,
  },
  thumb: { width: 52, height: 52, borderRadius: RADIUS.lg, backgroundColor: COLORS.surfaceSolid, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: FONTS.bold, fontSize: 15, color: COLORS.textPrimary },
  meta: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textSecondary },
});
