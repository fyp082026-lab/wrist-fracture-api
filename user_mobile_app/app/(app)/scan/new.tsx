/**
 * Scan form ("New scan") — where a scan starts.
 *
 * FLOW: 1. pick() takes or chooses an X-ray and checks it (imageIntake.checkPickedAsset), then
 *          runs the photo quality check (photoQualityRun.checkPickedPhoto: blur, glare, tilt and
 *          two views side by side). Its issues are warnings: the user can retake or analyse anyway.
 *       2. the user enters age and gender, and chooses the AI model(s)
 *       3. analyze() validates the form and calls analysis.runAnalysisPipeline(),
 *          which uploads the image and asks the server to analyse it
 *       4. on success the app opens the result screen: scan/[id].tsx
 *       Follow-up mode (opened from a patient's follow-up page with ?patientId=...): the scan is
 *       added to that existing patient, the gender is taken from the patient and the age is
 *       suggested from their last scan (followUp.suggestFollowUpAge); the user can change the age.
 *       Errors come back as AnalysisServiceError and are shown in the banner.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, BackHandler, Easing, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONTS, RADIUS, SPACING } from '@/design_theme/theme';
import { Banner, Button, Card, Header, Screen, styles as ui } from '@/ui_components/ui';
import { checkPickedAsset } from '@/app_logic/imageIntake';
import { checkPickedPhoto } from '@/app_logic/photoQualityRun';
import type { PhotoIssue, PhotoIssueKind } from '@/app_logic/photoQuality';
import {
  AnalysisServiceError,
  MAX_PATIENT_AGE_MONTHS,
  newScanId,
  runAnalysisPipeline,
  validatePatient,
} from '@/app_logic/analysis';
import { getPatientScans } from '@/app_logic/records';
import { suggestFollowUpAge } from '@/app_logic/followUp';
import { formatShortScanDate } from '@/app_logic/format';
import {
  formatAgeMonths,
  ANALYSIS_MODE_INFO,
  NEW_SCAN_DEFAULT_MODE,
  SCAN_MODE_CHOICES,
  runsBoneAge,
  type AnalysisMode,
  type PatientGender,
} from '@/app_logic/contract';

type Stage = 'idle' | 'uploading' | 'analyzing';

// Text shown in the progress card for each stage reported by runAnalysisPipeline().
const STAGE_TEXT: Record<Exclude<Stage, 'idle'>, string> = {
  uploading: 'Uploading X-ray securely…',
  analyzing: 'AI is analysing the X-ray. This can take up to a minute…',
};

// Icon of each analysis option in section 3 of the form.
const MODE_ICON: Record<AnalysisMode, keyof typeof Ionicons.glyphMap> = {
  fracture: 'scan-outline',
  bone_age: 'fitness-outline',
  both: 'layers-outline',
  fusion: 'sparkles-outline',
};

// Icon beside each photo quality warning.
const ISSUE_ICON: Record<PhotoIssueKind, keyof typeof Ionicons.glyphMap> = {
  blur: 'eye-off-outline',
  glare: 'sunny-outline',
  tilt: 'refresh-outline',
  wide: 'albums-outline',
};

/** State of the photo quality check for the chosen image. */
type PhotoCheck = { state: 'idle' | 'checking' | 'done' | 'skipped'; issues: PhotoIssue[] };

/** The existing patient of a follow-up scan, as shown on the form. */
interface FollowUpPatient { id: string; code: string | null; gender: PatientGender; lastAgeMonths: number; lastScanAt: string; scanCount: number }

export default function NewScan() {
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const [followUp, setFollowUp] = useState<FollowUpPatient | null>(null);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [years, setYears] = useState('');
  const [months, setMonths] = useState('');
  const [gender, setGender] = useState<PatientGender | null>(null);
  const [mode, setMode] = useState<AnalysisMode>(NEW_SCAN_DEFAULT_MODE);
  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [photoCheck, setPhotoCheck] = useState<PhotoCheck>({ state: 'idle', issues: [] });
  // Only the newest image's check may update the form.
  const checkToken = useRef(0);
  // One id per attempt, reused by "Try again" so a retry never duplicates the scan.
  const scanId = useRef<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const abort = useRef<AbortController | null>(null);

  // Follow-up mode: load the patient once, then fill in the gender and the suggested age.
  useEffect(() => {
    if (!patientId) return;
    let live = true;
    getPatientScans(String(patientId)).then(
      ({ patient, scans }) => {
        if (!live) return;
        const last = scans[scans.length - 1];
        const lastAge = last?.patient?.age_months ?? patient.age_months;
        const lastAt = last?.created_at ?? new Date().toISOString();
        setFollowUp({ id: patient.id, code: patient.patient_code, gender: patient.gender, lastAgeMonths: lastAge, lastScanAt: lastAt, scanCount: scans.length });
        setGender(patient.gender);
        const age = suggestFollowUpAge(lastAge, lastAt);
        setYears(String(Math.floor(age / 12)));
        setMonths(String(age % 12));
      },
      (e: Error) => live && setFollowUpError(e.message)
    );
    return () => { live = false; };
  }, [patientId]);

  const busy = stage !== 'idle';
  // The error banner sits at the top of the form while Analyse is at the bottom, so bring the
  // banner into view whenever a new error appears (test report item 7).
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (error || permissionDenied) scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [error, permissionDenied]);
  // Age in months, as the server and the bone age model expect it.
  const ageMonths = (parseInt(years || '0', 10) || 0) * 12 + (parseInt(months || '0', 10) || 0);

  // Back while uploading or analysing asks first and really cancels (test report item 8). If the
  // screen closes anyway, the request is cancelled so the result screen never opens on its own;
  // the server still finishes and saves the result, which then appears in History.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);
  // Asks before leaving while busy; the Analysing view's back arrow asks the same way.
  const askToLeave = useCallback(() => {
    const text = stage === 'uploading'
      ? 'The X-ray is still uploading. If you leave now, the upload is cancelled and nothing is analysed.'
      : 'The AI is still analysing. If you leave now, the result will appear in History when it is ready.';
    const leave = () => {
      abort.current?.abort();
      router.back();
    };
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(`Cancel analysis? ${text}`)) leave();
      return;
    }
    Alert.alert('Cancel analysis?', text, [
      { text: 'Keep waiting', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: leave },
    ]);
  }, [stage, router]);
  useEffect(() => {
    if (!busy) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      askToLeave();
      return true;
    });
    return () => sub.remove();
  }, [busy, askToLeave]);

  // Opens the camera or gallery, checks the chosen image, and stores its local
  // address in `imageUri` (previewed below, uploaded later by analyze()).
  const pick = async (source: 'camera' | 'library') => {
    setError(null);
    setPermissionDenied(false);
    try {
      // The gallery opens the system photo picker, which needs no permission; only the camera asks.
      // (Storage permissions are blocked in app.json, test report polish list.)
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setPermissionDenied(true);
          return;
        }
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ quality: 0.9 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const problem = checkPickedAsset(asset);
      if (problem) {
        setError(problem);
        return;
      }
      setImageUri(asset.uri);
      scanId.current = null; // new image → new scan
      setAttempted(false);
      // Photo quality check (warnings only). A failed check just shows nothing.
      const token = ++checkToken.current;
      setPhotoCheck({ state: 'checking', issues: [] });
      checkPickedPhoto(asset.uri, asset.width, asset.height).then((r) => {
        if (!mounted.current || token !== checkToken.current) return;
        setPhotoCheck(r ? { state: 'done', issues: r.issues } : { state: 'skipped', issues: [] });
      });
    } catch (e) {
      setError(`Could not open the ${source === 'camera' ? 'camera' : 'photo library'}: ${(e as Error).message}`);
    }
  };

  // Validates the form, then runs the whole pipeline. The result's scan id is
  // passed to the result screen through the route (/scan/<id>).
  const analyze = async () => {
    if (!imageUri) {
      setError('Choose or take a wrist X-ray first.');
      return;
    }
    if (patientId && !followUp) {
      setError(followUpError ?? 'The patient is still loading. Please wait a moment.');
      return;
    }
    if ((parseInt(months || '0', 10) || 0) > 11) {
      setError('Months must be between 0 and 11.');
      return;
    }
    const problem = validatePatient(ageMonths, gender);
    if (problem) {
      // A zero age and a too-high age get their own messages (test report item 12).
      setError(
        ageMonths < 1
          ? 'Enter the patient age: at least 1 month.'
          : ageMonths > MAX_PATIENT_AGE_MONTHS
            ? 'The patient age must be 20 years or less.'
            : 'Select the patient gender.'
      );
      return;
    }
    setError(null);
    scanId.current ??= newScanId();
    setAttempted(true);
    abort.current = new AbortController();
    setStage('uploading');
    try {
      const result = await runAnalysisPipeline({
        scanId: scanId.current,
        imageUri,
        patient: { ageMonths, gender: gender!, patientId: followUp?.id },
        mode,
        onProgress: (s) => setStage(s),
        signal: abort.current.signal,
      });
      if (!mounted.current || abort.current?.signal.aborted) return;
      router.replace({ pathname: '/scan/[id]', params: { id: result.scan_id } });
    } catch (e) {
      setStage('idle');
      if (e instanceof AnalysisServiceError) {
        if (e.type === 'cancelled') return;
        if (e.type === 'invalid_image' || e.type === 'image_missing') {
          scanId.current = null;
          setAttempted(false);
        }
        setError(e.friendlyMessage);
      } else {
        setError('Analysis failed, try again.');
      }
    }
  };

  // While uploading or analysing, the screen shows the design's "Analysing" view instead of
  // the form. The pipeline keeps running in this same screen, so cancel and back work as before.
  if (busy) {
    return (
      <Screen edges={['top', 'bottom', 'left', 'right']}>
        <Stack.Screen options={{ gestureEnabled: false }} />
        <Header title={stage === 'uploading' ? 'Uploading' : 'Analysing'} onBack={askToLeave} />
        <Card style={styles.scanCard}>
          <ScanningImage uri={imageUri} />
        </Card>
        <Text style={styles.stageText} accessibilityLiveRegion="polite">{STAGE_TEXT[stage as Exclude<Stage, 'idle'>]}</Text>
        <Card style={styles.stepsCard}>
          <Step state={stage === 'uploading' ? 'active' : 'done'} icon="cloud-upload-outline" label="Upload" />
          <Step state={stage === 'analyzing' ? 'active' : 'waiting'} icon="sync-outline" label="AI analysis" />
          <Step state="waiting" icon="clipboard-outline" label="Result" />
        </Card>
        <Button title="Cancel" variant="secondary" onPress={() => abort.current?.abort()} style={{ marginTop: SPACING.lg }} />
        <Text style={[ui.disclaimer, { marginTop: SPACING.lg }]}>AI-assisted finding. Decision support only, not a diagnosis.</Text>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} scrollRef={scrollRef}>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <Header
        title={patientId ? 'Follow-up scan' : 'New scan'}
        subtitle={patientId ? `${followUp?.code ?? 'Patient'} · same patient` : 'Wrist X-ray · AI-assisted analysis'}
        onBack={() => router.back()}
      />
      {followUpError ? <Banner kind="error" message={`Could not load the patient: ${followUpError}`} /> : null}

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {permissionDenied ? (
        <Banner kind="warning" message="Camera permission was denied. Allow camera access in Settings, or choose the X-ray from the gallery." onDismiss={() => setPermissionDenied(false)} />
      ) : null}
      {permissionDenied ? <Button title="Open Settings" variant="secondary" onPress={() => Linking.openSettings()} style={{ marginBottom: SPACING.base }} /> : null}

      <Text style={styles.section} accessibilityRole="header">1 · X-ray image</Text>
      <Card style={styles.groupCard}>
        {imageUri ? (
          <View>
            <View style={styles.previewWell}>
              <Image source={{ uri: imageUri }} style={styles.preview} contentFit="contain" accessibilityLabel="Selected X-ray" />
            </View>
            <PhotoCheckView check={photoCheck} />
            <View style={styles.pickRow}>
              <Button title="Retake" variant="secondary" icon="camera-outline" onPress={() => pick('camera')} style={{ flex: 1, paddingHorizontal: SPACING.sm }} />
              <Button title="Choose other" variant="secondary" icon="image-outline" onPress={() => pick('library')} style={{ flex: 1, paddingHorizontal: SPACING.sm }} />
            </View>
          </View>
        ) : (
          <View style={[styles.pickRow, { marginTop: 0 }]}>
            <PickTile icon="camera-outline" label="Take photo" onPress={() => pick('camera')} />
            <PickTile icon="image-outline" label="Choose from gallery" onPress={() => pick('library')} />
          </View>
        )}
      </Card>
      <Text style={styles.note}>Use only anonymised images. JPEG or PNG, up to 20 MB.</Text>

      <Text style={styles.section} accessibilityRole="header">2 · Patient</Text>
      {followUp ? (
        <Card style={styles.followCard}>
          <Text style={styles.modeTitle}>{followUp.code || 'Patient'} · {followUp.gender === 'F' ? 'Female' : 'Male'}</Text>
          <Text style={styles.modeText}>
            {`${followUp.scanCount} earlier scan${followUp.scanCount === 1 ? '' : 's'} · last ${formatShortScanDate(Date.parse(followUp.lastScanAt))} at ${formatAgeMonths(followUp.lastAgeMonths)}`}
          </Text>
        </Card>
      ) : null}
      <View style={styles.pickRow}>
        <InlineNumberField label="Years" accessibilityLabel="Age in years" placeholder="Enter age" value={years} onChangeText={(t) => setYears(t.replace(/\D/g, ''))} />
        <InlineNumberField label="Months" accessibilityLabel="Age, extra months" placeholder="0 to 11" value={months} onChangeText={(t) => setMonths(t.replace(/\D/g, ''))} />
      </View>
      {followUp ? null : (
      <View style={styles.pickRow} accessibilityRole="radiogroup" accessibilityLabel="Gender">
        {(['M', 'F'] as PatientGender[]).map((s) => (
          <Pressable
            key={s}
            onPress={() => setGender(s)}
            style={({ pressed }) => [styles.segment, gender === s && styles.segmentOn, pressed && gender !== s && { opacity: 0.8 }]}
            accessibilityRole="radio"
            accessibilityLabel={s === 'M' ? 'Male' : 'Female'}
            accessibilityState={{ checked: gender === s }}>
            <Text style={styles.segmentText}>{s === 'M' ? 'Male' : 'Female'}</Text>
          </Pressable>
        ))}
      </View>
      )}
      <Text style={styles.note}>
        {followUp
          ? 'The age is suggested from the last scan; change it if needed. The gender comes from the patient record.'
          : runsBoneAge(mode) ? 'Age and gender are used by the bone age model.' : 'Age and gender are saved with the scan.'}
      </Text>

      <Text style={styles.section} accessibilityRole="header">3 · AI analysis</Text>
      <View style={{ gap: SPACING.md, marginBottom: SPACING.xl }} accessibilityRole="radiogroup">
        {SCAN_MODE_CHOICES.map((m) => (
          <Pressable
            key={m}
            onPress={() => {
              setMode(m);
              // A different choice is a different scan, not a retry of the last one.
              if (m !== mode) {
                scanId.current = null;
                setAttempted(false);
              }
            }}
            style={({ pressed }) => [styles.mode, mode === m && styles.modeOn, pressed && mode !== m && { opacity: 0.85 }]}
            accessibilityRole="radio"
            accessibilityState={{ checked: mode === m }}
            accessibilityLabel={`${ANALYSIS_MODE_INFO[m].title}, ${ANALYSIS_MODE_INFO[m].model}`}
            accessibilityHint={ANALYSIS_MODE_INFO[m].description}>
            <Ionicons name={MODE_ICON[m]} size={24} color={COLORS.textPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.modeTitle}>{ANALYSIS_MODE_INFO[m].title}</Text>
              <Text style={styles.modeText}>{ANALYSIS_MODE_INFO[m].model}</Text>
              {mode === m ? <Text style={[styles.modeText, { marginTop: 4 }]}>{ANALYSIS_MODE_INFO[m].description}</Text> : null}
            </View>
            {mode === m ? (
              <Ionicons name="checkmark-circle" size={26} color={COLORS.primary} style={styles.checkOn} />
            ) : (
              <View style={styles.radioOff} />
            )}
          </Pressable>
        ))}
      </View>

      <Button title={attempted ? 'Try again' : photoCheck.issues.length ? 'Analyse anyway' : 'Analyse X-ray'} onPress={analyze} arrow />
      <Text style={[ui.disclaimer, { marginTop: SPACING.lg }]}>AI-assisted finding. Decision support only, not a diagnosis.</Text>
    </Screen>
  );
}

/** Result of the photo quality check under the preview: a spinner, a short all-clear, or the warnings. */
function PhotoCheckView({ check }: { check: PhotoCheck }) {
  if (check.state === 'checking') {
    return (
      <View style={styles.checkRow} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={COLORS.primaryBright} />
        <Text style={styles.checkText}>Checking photo quality…</Text>
      </View>
    );
  }
  if (check.state !== 'done') return null;
  if (check.issues.length === 0) {
    return (
      <View style={styles.checkRow} accessibilityLiveRegion="polite">
        <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.status.intact.text} />
        <Text style={styles.checkText}>Photo looks good: sharp, no glare, not tilted.</Text>
      </View>
    );
  }
  const tone = COLORS.status.lowConfidence;
  return (
    <View style={[styles.checkBox, { backgroundColor: tone.bg, borderColor: tone.border }]} accessibilityRole="alert">
      <Text style={[styles.checkTitle, { color: tone.text }]}>Photo check</Text>
      {check.issues.map((i) => (
        <View key={i.kind} style={styles.checkIssue}>
          <Ionicons name={ISSUE_ICON[i.kind]} size={16} color={tone.text} style={{ marginTop: 1 }} />
          <Text style={[styles.checkIssueText, { color: tone.text }]}>{i.message}</Text>
        </View>
      ))}
      <Text style={[styles.checkHint, { color: tone.text }]}>You can retake it, or analyse it anyway.</Text>
    </View>
  );
}

/** "Years" / "Months" box with the label inside on the left, as in the design. Digits only. */
function InlineNumberField({ label, accessibilityLabel, placeholder, value, onChangeText }: {
  label: string; accessibilityLabel: string; placeholder: string; value: string; onChangeText: (t: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.inline, focused && { borderColor: COLORS.focusRing, borderWidth: 1.5 }]}>
      <Text style={styles.inlineLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
        selectionColor={COLORS.primaryBright}
        keyboardType="number-pad"
        maxLength={2}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.inlineInput}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
}

/** The selected X-ray in a dark well, with a light line sweeping over it while the AI works. */
function ScanningImage({ uri }: { uri: string | null }) {
  const [height, setHeight] = useState(0);
  const [sweep] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [sweep]);
  return (
    <View style={styles.scanWell} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityLabel="X-ray being analysed" /> : null}
      {height > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.scanLine, { transform: [{ translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [8, height - 10] }) }] }]}
        />
      ) : null}
    </View>
  );
}

/** One of the two large "Take photo" / "Choose from gallery" buttons. */
function PickTile({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tile, pressed && { backgroundColor: COLORS.surface }]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={28} color={COLORS.textPrimary} />
      <Text style={styles.tileText}>{label}</Text>
    </Pressable>
  );
}

/** One line of the Upload -> AI analysis -> Result progress list. */
function Step({ state, icon, label }: { state: 'done' | 'active' | 'waiting'; icon: keyof typeof Ionicons.glyphMap; label: string }) {
  const status = state === 'done' ? 'done' : state === 'active' ? 'in progress' : 'waiting';
  return (
    <View style={styles.step} accessible accessibilityLabel={`${label}, ${status}`}>
      <View style={[styles.stepCircle, state === 'done' && styles.stepDone]}>
        {state === 'done' ? (
          <Ionicons name="checkmark" size={20} color={COLORS.status.intact.text} />
        ) : state === 'active' ? (
          <ActivityIndicator size="small" color={COLORS.textPrimary} />
        ) : (
          <Ionicons name={icon} size={18} color={COLORS.textSecondary} />
        )}
      </View>
      <Text style={[styles.stepText, state === 'waiting' && { color: COLORS.textSecondary }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.textPrimary, marginBottom: SPACING.sm },
  note: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: SPACING.sm, marginBottom: SPACING.lg, lineHeight: 17 },
  groupCard: { padding: SPACING.md, borderRadius: RADIUS.xl },
  followCard: { padding: SPACING.md, borderRadius: RADIUS.xl, gap: 2 },
  pickRow: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.md },
  tile: {
    flex: 1, minHeight: 120, borderRadius: RADIUS.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.surfaceBorderHigh,
    backgroundColor: COLORS.surfaceLowest, alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, padding: SPACING.md,
  },
  tileText: { fontFamily: FONTS.semibold, fontSize: 13, color: COLORS.textPrimary, textAlign: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.md },
  checkText: { fontFamily: FONTS.regular, fontSize: 13, color: COLORS.textSecondary, flex: 1 },
  checkBox: { marginTop: SPACING.md, borderWidth: 1, borderRadius: RADIUS.lg, padding: SPACING.md, gap: SPACING.sm },
  checkTitle: { fontFamily: FONTS.semibold, fontSize: 14 },
  checkIssue: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'flex-start' },
  checkIssueText: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, flex: 1 },
  checkHint: { fontFamily: FONTS.regular, fontSize: 12, opacity: 0.9 },
  previewWell: { borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: COLORS.imageWell },
  preview: { width: '100%', height: 220 },
  inline: {
    flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingLeft: SPACING.base,
    borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.surfaceBorderHigh, backgroundColor: COLORS.surfaceLow,
  },
  inlineLabel: { fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.textPrimary },
  inlineInput: { flex: 1, minHeight: 50, paddingHorizontal: SPACING.md, textAlign: 'right', fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textPrimary },
  segment: {
    flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50,
    borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.surfaceBorderHigh, backgroundColor: COLORS.surfaceLow,
  },
  segmentOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primary },
  segmentText: { fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.textPrimary },
  mode: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 60, paddingVertical: SPACING.md, paddingHorizontal: SPACING.base,
    borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.surfaceBorderHigh, backgroundColor: COLORS.surfaceLow,
  },
  modeOn: { borderColor: COLORS.primaryBright, backgroundColor: 'rgba(2, 114, 234, 0.35)' },
  modeTitle: { fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.textPrimary },
  modeText: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  radioOff: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.textPrimary },
  checkOn: { backgroundColor: '#FFFFFF', borderRadius: 13, overflow: 'hidden' },
  scanCard: { padding: SPACING.md },
  scanWell: { width: '100%', height: 360, borderRadius: RADIUS.xl, overflow: 'hidden', backgroundColor: COLORS.imageWell },
  scanLine: { position: 'absolute', left: 0, right: 0, top: 0, height: 2, backgroundColor: '#FFFFFF', opacity: 0.9 },
  stageText: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 24, color: COLORS.textPrimary, textAlign: 'center', marginVertical: SPACING.xl },
  stepsCard: { gap: SPACING.base, paddingVertical: SPACING.lg },
  step: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  stepCircle: {
    width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: COLORS.surfaceBorderHigh,
    backgroundColor: COLORS.surfaceLow, alignItems: 'center', justifyContent: 'center',
  },
  stepDone: { borderColor: COLORS.status.intact.border, backgroundColor: COLORS.status.intact.bg },
  stepText: { fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.textPrimary },
});
