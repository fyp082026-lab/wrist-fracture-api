/**
 * api.ts — the admin website's only link to the outside world.
 *
 * FLOW: a dashboard page calls api.users() / api.scans() / ... -> request()
 * adds the admin's sign-in token -> analysis server (/admin/api, see
 * analysis_server/admin.py) -> typed JSON goes back to the page that asked.
 * Also holds the Supabase client (sign-in) and small text formatters.
 */
import { createClient } from '@supabase/supabase-js';

// Supabase client, used for sign-in only (App.tsx). Data never comes from here;
// it comes from the analysis server through request() below.
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL as string,
  import.meta.env.VITE_SUPABASE_ANON_KEY as string,
  { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pediafracture-admin' } }
);

export type Role = 'user' | 'admin';

/** One row of the Users page, as sent by GET /admin/api/users. */
export interface Account {
  id: string;
  email: string | null;
  full_name: string | null;
  organisation: string | null;
  role: Role;
  created_at: string | null;
}

export type ScanStatus = 'uploaded' | 'analyzing' | 'completed' | 'failed';

/** Which AI models a scan ran. */
export type AnalysisMode = 'fracture' | 'bone_age' | 'both' | 'fusion';

/** Readable name of each analysis mode. Shown by the Scans page and the scan drawer. */
export const MODE_LABEL: Record<AnalysisMode, string> = {
  fracture: 'Fracture detection',
  bone_age: 'Bone age',
  both: 'Fracture + bone age',
  fusion: 'Fusion AI · fracture type',
};

// Did a scan run this model? Used by Scans.tsx and ScanDrawer.tsx to show
// "Not run" instead of an empty result.
export const runsFracture = (m: AnalysisMode | null | undefined) => m !== 'bone_age';
export const runsBoneAge = (m: AnalysisMode | null | undefined) => m !== 'fracture';

/** One row of the Scans table, as sent by GET /admin/api/scans. */
export interface ScanRow {
  id: string;
  user_id: string;
  patient_id: string | null;
  status: ScanStatus;
  analysis_mode: AnalysisMode | null;
  created_at: string;
  user_email: string | null;
  patient_code: string | null;
  patient_age_months: number | null;
  patient_gender: 'M' | 'F' | null;
  fracture_detected: boolean | null;
  confidence: number | null;
  bone_age_months: number | null;
  /** The admin review of the fracture finding, if any (migration 012). */
  review_verdict: Verdict | null;
}

/** An admin's answer about a fracture finding. */
export type Verdict = 'correct' | 'false_alarm' | 'missed' | 'wrong_place';
/** Short name of each answer, for pills and counts. */
export const VERDICT_LABEL: Record<Verdict, string> = {
  correct: 'Right',
  false_alarm: 'False alarm',
  missed: 'Missed fracture',
  wrong_place: 'Wrong place',
};
/** The answers that fit what the AI said: a suggested fracture can be right, a false alarm or in the
 * wrong place; "no fracture" can be right or a missed fracture. Same rule as the server. */
export const verdictsFor = (fractureSuggested: boolean): Verdict[] =>
  fractureSuggested ? ['correct', 'false_alarm', 'wrong_place'] : ['correct', 'missed'];

/** A saved review, as sent by the server. */
export interface Feedback {
  scan_id: string;
  verdict: Verdict;
  type_correct: boolean | null;
  note: string | null;
  ai_fracture_detected: boolean | null;
  ai_confidence: number | null;
  ai_fracture_type: string | null;
  reviewed_by: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string;
}

/** Review filter of the Scans table. */
export type ReviewFilter = 'unreviewed' | 'reviewed' | 'wrong';

/** One fracture box (corners as fractions of the image). Drawn by ScanDrawer.tsx. */
export interface Detection {
  label: string;
  confidence: number;
  box_normalized: [number, number, number, number];
  /** Fusion AI estimate for this box; absent when not run. */
  fracture_type?: FractureType;
  type_confidence?: number;
}

/** Fusion AI fracture types. Same names as the app and the database (contracts/fracture_classes.json). */
export type FractureType = 'physeal' | 'metaphyseal' | 'shaft';
export const FRACTURE_TYPE_NAMES: Record<FractureType, string> = {
  physeal: 'Physeal (growth plate)',
  metaphyseal: 'Metaphyseal',
  shaft: 'Shaft (diaphyseal)',
};

/** Everything about one scan, as sent by GET /admin/api/scans/{id}. Shown by ScanDrawer.tsx. */
export interface ScanDetail {
  scan: { id: string; user_id: string; status: ScanStatus; analysis_mode: AnalysisMode | null; created_at: string; image_path: string };
  patient: { patient_code: string | null; age_months: number | null; gender: 'M' | 'F' | null } | null;
  result: {
    analysis_mode?: AnalysisMode | null;
    /** null when fracture detection was not run. */
    fracture_detected: boolean | null;
    confidence: number | null;
    fracture_confidence?: number | null;
    detections: Detection[] | null;
    bone_age_months: number | null;
    /** Fusion AI estimate for the most confident box; null when not run. */
    fracture_type?: FractureType | null;
    clinical_disclaimer: string | null;
    created_at: string;
  } | null;
  user_email: string | null;
  image_url: string | null;
  feedback: Feedback | null;
}

/** Admin review counts for a fracture model (fracture detection, Fusion AI). */
export interface ReviewStats {
  /** Finished scans with a fracture finding that could be reviewed. */
  reviewable: number;
  reviewed: number;
  correct: number;
  false_alarm: number;
  missed: number;
  wrong_place: number;
  /** correct / reviewed; null with no reviews. */
  agreement: number | null;
  /** By the AI's answer: fracture at or above the review cut-off, below it, or no fracture. */
  bands: Record<'higher' | 'lower' | 'no_fracture', { reviewed: number; correct: number }>;
  type_checked: number;
  type_correct: number;
}

/** Live numbers for one model, from every scan that ran it. */
export interface ModelStatsBase {
  scans: number;
  completed: number;
  failed: number;
  in_progress: number;
}

export interface FractureStats extends ModelStatsBase {
  model: 'fracture';
  fracture_suggested: number;
  no_fracture: number;
  lower_confidence: number;
  low_confidence_threshold: number;
  mean_confidence: number | null;
  confidence_bins: number[];
  review: ReviewStats;
}

export interface BoneAgeStats extends ModelStatsBase {
  model: 'bone_age';
  with_estimate: number;
  mean_abs_gap_months: number | null;
  mean_gap_months: number | null;
  within_12_months: number;
  points: { actual_months: number; bone_age_months: number }[];
}

/** Fusion AI: the fracture numbers, plus how many suggested fractures of each type. */
export interface FusionStats extends ModelStatsBase {
  model: 'fusion';
  fracture_suggested: number;
  no_fracture: number;
  lower_confidence: number;
  low_confidence_threshold: number;
  mean_confidence: number | null;
  confidence_bins: number[];
  review: ReviewStats;
  /** Suggested fractures per type ("physeal", "metaphyseal", "shaft", or "not_typed"). */
  fracture_types: Record<string, number>;
}

export type ModelStats = FractureStats | BoneAgeStats | FusionStats;

/** A failed server call with its HTTP status. App.tsx reads the status (401/403/503)
 * to decide what to show; pages show the message. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Sends one request to the analysis server with the admin's token (GET unless a method is given;
 * a body is sent as JSON). Result goes to: the `api` functions below, and from them to the
 * calling page. A non-200 answer is thrown as ApiError.
 */
async function request<T>(path: string, init?: { method: 'POST' | 'DELETE'; body?: unknown }): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError(401, 'Not signed in');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init?.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, {
    method: init?.method ?? 'GET',
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const detail = typeof body?.detail === 'string' ? body.detail : null;
    throw new ApiError(res.status, detail ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

/**
 * One function per server route. Each returns its JSON to the page that called it:
 *   me -> App.tsx (admin check)      users -> Users.tsx      scans -> Scans.tsx
 *   modelStats -> AiModel.tsx        scan, saveFeedback, clearFeedback -> ScanDrawer.tsx
 */
export const api = {
  me: () => request<{ email: string; role: Role }>('/admin/api/me'),
  users: () => request<{ users: Account[] }>('/admin/api/users'),
  scans: (params: { status?: string; userId?: string; model?: 'fracture' | 'bone_age' | 'fusion'; review?: ReviewFilter; limit: number; offset: number }) => {
    const q = new URLSearchParams({ limit: String(params.limit), offset: String(params.offset) });
    if (params.review) q.set('review', params.review);
    if (params.status) q.set('status', params.status);
    if (params.userId) q.set('user_id', params.userId);
    if (params.model) q.set('model', params.model);
    return request<{ scans: ScanRow[]; total: number }>(`/admin/api/scans?${q}`);
  },
  modelStats: (model: 'fracture' | 'bone_age' | 'fusion') => request<ModelStats>(`/admin/api/models/${model}/stats`),
  scan: (id: string) => request<ScanDetail>(`/admin/api/scans/${encodeURIComponent(id)}`),
  saveFeedback: (id: string, body: { verdict: Verdict; type_correct: boolean | null; note: string | null }) =>
    request<{ feedback: Feedback }>(`/admin/api/scans/${encodeURIComponent(id)}/feedback`, { method: 'POST', body }),
  clearFeedback: (id: string) =>
    request<{ feedback: null }>(`/admin/api/scans/${encodeURIComponent(id)}/feedback`, { method: 'DELETE' }),
};

/** Months -> "7y 3m". Used wherever an age is shown (Scans, ScanDrawer, AiModel). */
export function formatMonths(months: number | null | undefined): string {
  if (months == null) return 'Not available';
  const m = Math.round(Number(months));
  return `${Math.floor(m / 12)}y ${m % 12}m`;
}

/** A date -> "5 min ago" / "3 d ago". Used by the "When" column of the Scans table. */
export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : formatDate(iso);
}

/** A date -> a short readable date. Used by the Users page, the scan drawer and relativeTime(). */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? 'Unknown'
    : d.toLocaleDateString(undefined, { dateStyle: "medium" });
}
