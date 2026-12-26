/**
 * Read-side data for the user's own records. Row Level Security limits
 * every query to the signed-in user; separate queries are merged here so the
 * app does not depend on PostgREST foreign-key embedding.
 *
 * FLOW: Supabase tables `scans`, `patients`, `analysis_results` ->
 *   listScans()     -> scan_data_hooks/useScans.ts -> Home and History screens
 *   getScanRecord() -> result screen (app/(app)/scan/[id].tsx)
 *   summarize()     -> the counters on the Home screen
 *   listPatients()  -> the follow-up list (app/(app)/follow-up/index.tsx)
 *   getPatientScans() -> a patient's follow-up page (app/(app)/patient/[id].tsx)
 * Nothing here writes to the database.
 */
import { supabase } from '@/app_logic/supabase';
import {
  type AnalysisMode,
  type AnalysisResultRow,
  type PatientGender,
  type DisplayStatus,
  type ScanStatus,
  STALE_UPLOAD_MS,
  STORAGE_BUCKET,
  parseAnalysisResultRow,
  toAnalysisMode,
  xrayWarningFrom,
} from '@/app_logic/contract';
import { summarizePatients, type PatientOverview, type PatientRowLite, type ScanRowLite } from '@/app_logic/followUp';

const SIGNED_URL_SECONDS = 60 * 30;

/** The patient details shown next to a scan. */
export interface PatientSummary {
  id: string;
  patient_code: string | null;
  age_months: number;
  gender: PatientGender;
}

/** One scan as shown in a list (Home, History). Returned by listScans(). */
export interface ScanListItem {
  id: string;
  /** Which models the scan ran: fracture detection, bone age, or both. */
  mode: AnalysisMode;
  /** Shown to the user. 'not_analysed' is an old 'uploaded' scan (see effectiveStatus). */
  status: DisplayStatus;
  created_at: string;
  image_path: string;
  patient: PatientSummary | null;
  result: Pick<AnalysisResultRow, 'fracture_detected' | 'confidence' | 'bone_age_months' | 'clinical_disclaimer'> | null;
}

/** One scan with its full result and a temporary link to the X-ray. Returned by getScanRecord(). */
export interface ScanRecord extends Omit<ScanListItem, 'result'> {
  result: AnalysisResultRow | null;
  /** A result row exists but could not be read (shown as an error, not "still working"). */
  resultUnreadable: boolean;
  imageUrl: string | null;
}

/** Error with a message that is safe to show. Thrown by fail(); shown by the screens. */
export class RecordsError extends Error {}

/** Turns a Supabase error into a RecordsError (a clear "no internet" text when offline). */
function fail(error: { message?: string } | null, fallback: string): never {
  const offline = /network|fetch|internet|offline/i.test(error?.message ?? '');
  throw new RecordsError(
    offline ? 'No internet connection. Please check your network and try again.' : fallback
  );
}

/** Loads the patients for a set of ids. Result goes to: listScans() and getScanRecord(). */
async function patientsById(ids: (string | null)[]): Promise<Map<string, PatientSummary>> {
  const unique = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  if (unique.length === 0) return new Map();
  const { data, error } = await supabase
    .from('patients')
    .select('id, patient_code, age_months, gender')
    .in('id', unique);
  if (error) fail(error, 'Could not load patient details.');
  return new Map((data ?? []).map((p) => [p.id as string, p as PatientSummary]));
}

// A saved result means the analysis finished, whatever the status column says
// (a failed status update must never hide a result that is already stored).
// An 'uploaded' scan older than STALE_UPLOAD_MS was never picked up by the server
// (the upload or the request was dropped), so it is shown as 'not_analysed'
// instead of looking like work in progress. Only the display changes.
// Result goes to: listScans() and getScanRecord(), as the status the screens display.
export function effectiveStatus(
  status: string,
  hasResult: boolean,
  createdAt?: string | null,
  now: number = Date.now()
): DisplayStatus {
  if (hasResult) return 'completed';
  if (status === 'uploaded' && createdAt) {
    const created = Date.parse(createdAt);
    if (!Number.isNaN(created) && now - created > STALE_UPLOAD_MS) return 'not_analysed';
  }
  return status as ScanStatus;
}

/** The patient as shown with one scan: the age is the age at that scan (follow-ups, migration 011). */
function patientAtScan(p: PatientSummary | undefined, scanAge: number | null | undefined): PatientSummary | null {
  if (!p) return null;
  return scanAge != null ? { ...p, age_months: scanAge } : p;
}

/** The user's scans, newest first, each joined with its patient and short result.
 * Result goes to: useScans() -> Home and History screens. */
export async function listScans(limit = 100): Promise<ScanListItem[]> {
  const { data: scans, error } = await supabase
    .from('scans')
    .select('id, status, analysis_mode, created_at, image_path, patient_id, patient_age_months')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error, 'Could not load your scans.');
  const rows = scans ?? [];
  if (rows.length === 0) return [];

  const [patients, results] = await Promise.all([
    patientsById(rows.map((r) => r.patient_id)),
    supabase
      .from('analysis_results')
      .select('scan_id, fracture_detected, confidence, bone_age_months, clinical_disclaimer')
      .in('scan_id', rows.map((r) => r.id)),
  ]);
  if (results.error) fail(results.error, 'Could not load analysis results.');
  const resultMap = new Map((results.data ?? []).map((r) => [r.scan_id as string, r]));

  return rows.map((r) => ({
    id: r.id,
    status: effectiveStatus(r.status, resultMap.has(r.id), r.created_at),
    mode: toAnalysisMode(r.analysis_mode),
    created_at: r.created_at,
    image_path: r.image_path,
    patient: r.patient_id ? patientAtScan(patients.get(r.patient_id), r.patient_age_months) : null,
    result: (resultMap.get(r.id) as ScanListItem['result']) ?? null,
  }));
}

/** Everything about one scan: scan row, patient, full checked result and a 30-minute
 * link to the X-ray image. Result goes to: the result screen (app/(app)/scan/[id].tsx). */
export async function getScanRecord(scanId: string): Promise<ScanRecord> {
  const { data: scan, error } = await supabase
    .from('scans')
    .select('id, status, analysis_mode, created_at, image_path, patient_id, patient_age_months')
    .eq('id', scanId)
    .maybeSingle();
  if (error) fail(error, 'Could not load this scan.');
  if (!scan) throw new RecordsError('This scan was not found in your account.');

  const [patients, resultRes, signed] = await Promise.all([
    patientsById([scan.patient_id]),
    supabase
      .from('analysis_results')
      .select('*')
      .eq('scan_id', scanId)
      .order('created_at', { ascending: false })
      .limit(1),
    supabase.storage.from(STORAGE_BUCKET).createSignedUrl(scan.image_path, SIGNED_URL_SECONDS),
  ]);
  if (resultRes.error) fail(resultRes.error, 'Could not load the analysis result.');

  let result: AnalysisResultRow | null = null;
  let resultUnreadable = false;
  const row = resultRes.data?.[0];
  if (row) {
    try {
      result = parseAnalysisResultRow(row);
    } catch {
      result = null;
      resultUnreadable = true; // saved but unreadable: say so instead of "still working"
    }
  }

  return {
    id: scan.id,
    status: effectiveStatus(scan.status, Boolean(row), scan.created_at),
    mode: toAnalysisMode(scan.analysis_mode),
    created_at: scan.created_at,
    image_path: scan.image_path,
    patient: scan.patient_id ? patientAtScan(patients.get(scan.patient_id), scan.patient_age_months) : null,
    result,
    resultUnreadable,
    imageUrl: signed.data?.signedUrl ?? null,
  };
}

/** The user's patients that have at least one scan, most recently scanned first.
 * Result goes to: the follow-up list (app/(app)/follow-up/index.tsx). */
export async function listPatients(): Promise<PatientOverview[]> {
  const [patients, scans] = await Promise.all([
    supabase.from('patients').select('id, patient_code, gender, age_months'),
    supabase.from('scans').select('id, patient_id, created_at, patient_age_months').order('created_at', { ascending: true }).limit(1000),
  ]);
  if (patients.error) fail(patients.error, 'Could not load your patients.');
  if (scans.error) fail(scans.error, 'Could not load your scans.');
  return summarizePatients((patients.data ?? []) as PatientRowLite[], (scans.data ?? []) as ScanRowLite[]);
}

/** One patient and all their scans, oldest first, each with its full result and a temporary
 * image link. Result goes to: the patient's follow-up page (app/(app)/patient/[id].tsx). */
export async function getPatientScans(patientId: string): Promise<{ patient: PatientSummary; scans: ScanRecord[] }> {
  const { data: patient, error } = await supabase
    .from('patients')
    .select('id, patient_code, age_months, gender')
    .eq('id', patientId)
    .maybeSingle();
  if (error) fail(error, 'Could not load this patient.');
  if (!patient) throw new RecordsError('This patient was not found in your account.');

  const { data: scans, error: scansError } = await supabase
    .from('scans')
    .select('id, status, analysis_mode, created_at, image_path, patient_id, patient_age_months')
    .eq('patient_id', patientId)
    .order('created_at', { ascending: true });
  if (scansError) fail(scansError, 'Could not load this patient\'s scans.');
  const rows = scans ?? [];
  if (rows.length === 0) return { patient: patient as PatientSummary, scans: [] };

  const [resultsRes, signed] = await Promise.all([
    supabase.from('analysis_results').select('*').in('scan_id', rows.map((r) => r.id)),
    supabase.storage.from(STORAGE_BUCKET).createSignedUrls(rows.map((r) => r.image_path), SIGNED_URL_SECONDS),
  ]);
  if (resultsRes.error) fail(resultsRes.error, 'Could not load the analysis results.');
  const resultRows = new Map((resultsRes.data ?? []).map((r) => [r.scan_id as string, r]));
  const urls = new Map((signed.data ?? []).map((u) => [u.path ?? '', u.signedUrl ?? null]));

  return {
    patient: patient as PatientSummary,
    scans: rows.map((scan) => {
      const row = resultRows.get(scan.id);
      let result: AnalysisResultRow | null = null;
      let resultUnreadable = false;
      if (row) {
        try {
          result = parseAnalysisResultRow(row);
        } catch {
          resultUnreadable = true;
        }
      }
      return {
        id: scan.id,
        status: effectiveStatus(scan.status, Boolean(row), scan.created_at),
        mode: toAnalysisMode(scan.analysis_mode),
        created_at: scan.created_at,
        image_path: scan.image_path,
        patient: patientAtScan(patient as PatientSummary, scan.patient_age_months),
        result,
        resultUnreadable,
        imageUrl: urls.get(scan.image_path) ?? null,
      };
    }),
  };
}

/** The counters shown on the Home screen. Returned by summarize(). */
export interface ScanStats {
  total: number;
  completed: number;
  fractures: number;
  pending: number;
  failed: number;
}

/** Counts scans by outcome. Input: the list from listScans(). Result goes to: the Home screen tiles. */
export function summarize(items: ScanListItem[]): ScanStats {
  return {
    total: items.length,
    completed: items.filter((s) => s.status === 'completed').length,
    // A flagged scan (possibly not a wrist X-ray) is not counted as a suggested fracture.
    fractures: items.filter((s) => s.result?.fracture_detected && !xrayWarningFrom(s.result.clinical_disclaimer)).length,
    pending: items.filter((s) => s.status === 'uploaded' || s.status === 'analyzing').length,
    failed: items.filter((s) => s.status === 'failed').length,
  };
}

/** The History filter chips. 'review' holds completed scans whose image may not be a wrist X-ray. */
export type HistoryFilter = 'all' | 'fracture' | 'clear' | 'review' | 'pending' | 'failed';

/**
 * Whether a scan belongs under a History filter chip. A flagged scan (possibly not a wrist X-ray)
 * has no valid finding, so it is listed only under "Needs review", never under "Fracture
 * suggested" or "No fracture" (test report item 2). Result goes to: the History screen.
 */
export function matchesHistoryFilter(s: ScanListItem, filter: HistoryFilter): boolean {
  const flagged = s.status === 'completed' && xrayWarningFrom(s.result?.clinical_disclaimer) != null;
  switch (filter) {
    case 'fracture': return !flagged && s.result?.fracture_detected === true;
    case 'clear': return !flagged && s.result?.fracture_detected === false;
    case 'review': return flagged;
    case 'pending': return s.status === 'uploaded' || s.status === 'analyzing';
    case 'failed': return s.status === 'failed';
    default: return true;
  }
}
