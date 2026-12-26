/**
 * Follow-up scans: pure helpers for linking scans of one patient and comparing them.
 *
 * FLOW: Home -> "Follow-up scan" -> app/(app)/follow-up/index.tsx lists the user's patients
 *   (summarizePatients) -> a patient's page app/(app)/patient/[id].tsx shows their scans oldest
 *   to newest and two of them side by side (defaultComparePair, daysBetween, changeBetween)
 *   -> "Start follow-up scan" opens the scan form for that patient with the age suggested by
 *   suggestFollowUpAge(). The data itself is read by records.ts.
 * Nothing here touches the network, so it is unit-tested (app_logic_tests/followUp.test.ts).
 */
import { deriveFindingStatus, isUnreliableResult, type PatientGender } from './contract';

/** Oldest age the app accepts (20 years), the same limit as the scan form and the database. */
const MAX_AGE_MONTHS = 240;

/** One patient in the follow-up list. */
export interface PatientOverview {
  id: string;
  patient_code: string | null;
  gender: PatientGender;
  /** Age at the newest scan (or the patient's age when no scan saved its own). */
  latestAgeMonths: number;
  scanCount: number;
  firstScanAt: string;
  lastScanAt: string;
}

export interface PatientRowLite { id: string; patient_code: string | null; gender: PatientGender; age_months: number }
export interface ScanRowLite { id: string; patient_id: string | null; created_at: string; patient_age_months: number | null }

const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** The age of a patient at one scan: the scan's own age (migration 011), else the patient's. */
export function ageAtScan(scan: Pick<ScanRowLite, 'patient_age_months'>, patient: Pick<PatientRowLite, 'age_months'>): number {
  return scan.patient_age_months ?? patient.age_months;
}

/**
 * Groups the user's scans by patient for the follow-up list, most recently scanned first.
 * Patients without any scan are left out (there is nothing to follow up).
 */
export function summarizePatients(patients: PatientRowLite[], scans: ScanRowLite[]): PatientOverview[] {
  const byPatient = new Map<string, ScanRowLite[]>();
  for (const s of scans) {
    if (!s.patient_id) continue;
    const list = byPatient.get(s.patient_id) ?? [];
    list.push(s);
    byPatient.set(s.patient_id, list);
  }
  const out: PatientOverview[] = [];
  for (const p of patients) {
    const list = byPatient.get(p.id);
    if (!list?.length) continue;
    list.sort((a, b) => time(a.created_at) - time(b.created_at));
    const last = list[list.length - 1];
    out.push({
      id: p.id,
      patient_code: p.patient_code,
      gender: p.gender,
      latestAgeMonths: ageAtScan(last, p),
      scanCount: list.length,
      firstScanAt: list[0].created_at,
      lastScanAt: last.created_at,
    });
  }
  return out.sort((a, b) => time(b.lastScanAt) - time(a.lastScanAt));
}

/** Filters the follow-up list by the text typed in its search box (patient code). */
export function matchesPatientSearch(p: Pick<PatientOverview, 'patient_code'>, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || (p.patient_code ?? '').toLowerCase().includes(q);
}

/** Whole calendar months from one date to another (0 when `to` is earlier). */
export function monthsBetween(fromIso: string, to: Date): number {
  const from = new Date(time(fromIso));
  let m = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (to.getDate() < from.getDate()) m -= 1;
  return Math.max(0, m);
}

/**
 * The age suggested on a follow-up scan: the age at the last scan plus the whole months since
 * it, capped at the app's maximum. The user can still change it on the form.
 */
export function suggestFollowUpAge(lastAgeMonths: number, lastScanAt: string, now: Date = new Date()): number {
  return Math.min(MAX_AGE_MONTHS, Math.max(1, lastAgeMonths + monthsBetween(lastScanAt, now)));
}

/** Whole days between two scans (absolute). */
export function daysBetween(aIso: string, bIso: string): number {
  return Math.round(Math.abs(time(bIso) - time(aIso)) / 86_400_000);
}

/** "Same day", "1 day", "12 days", "about 3 months". Shown between the two compared scans. */
export function gapText(days: number): string {
  if (days === 0) return 'Same day';
  if (days < 60) return `${days} day${days === 1 ? '' : 's'}`;
  return `about ${Math.round(days / 30.4)} months`;
}

/** The two scans compared first: the oldest and the newest (indexes into an oldest-first list). */
export function defaultComparePair(count: number): [number, number] | null {
  if (count < 2) return null;
  return [0, count - 1];
}

/**
 * Picking a scan in the timeline: it replaces whichever compared scan is nearer in time, and
 * the pair is kept in time order (earlier on the left). Returns the new pair of indexes.
 */
export function pickForCompare(pair: [number, number], index: number): [number, number] {
  if (index === pair[0] || index === pair[1]) return pair;
  const [a, b] = Math.abs(index - pair[0]) <= Math.abs(index - pair[1]) ? [index, pair[1]] : [pair[0], index];
  return a < b ? [a, b] : [b, a];
}

/** What a compared scan's result needs here. */
export interface CompareResult {
  fracture_detected: boolean | null;
  confidence: number | null;
  detections: unknown[];
  clinical_disclaimer: string | null;
}

/**
 * One plain sentence on how the fracture finding changed from the earlier to the later scan.
 * It describes what the AI suggested on each X-ray, never healing or a diagnosis.
 */
export function changeBetween(earlier: CompareResult | null, later: CompareResult | null): string {
  if (!earlier || !later) return 'One of these scans has no result, so they cannot be compared.';
  if (isUnreliableResult(earlier) || isUnreliableResult(later)) {
    return 'One of these images may not be a wrist X-ray, so the AI results are not compared.';
  }
  if (earlier.fracture_detected === null || later.fracture_detected === null) {
    return 'Fracture detection did not run on both scans, so only the bone age can be compared.';
  }
  const state = (r: CompareResult) => (r.fracture_detected ? deriveFindingStatus(true, r.confidence) : 'no_fracture');
  const a = state(earlier);
  const b = state(later);
  const regions = (r: CompareResult) => `${r.detections.length} region${r.detections.length === 1 ? '' : 's'}`;
  if (a === 'no_fracture' && b === 'no_fracture') return 'The AI suggested no fracture on either X-ray.';
  if (a !== 'no_fracture' && b === 'no_fracture') return 'The AI suggested a fracture on the earlier X-ray and none on the later one.';
  if (a === 'no_fracture' && b !== 'no_fracture') return 'The AI suggested no fracture on the earlier X-ray but a fracture on the later one.';
  const pct = (r: CompareResult) => (r.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'unknown');
  return `The AI suggested a fracture on both X-rays: ${regions(earlier)} at ${pct(earlier)} top confidence earlier, ${regions(later)} at ${pct(later)} later.`;
}
