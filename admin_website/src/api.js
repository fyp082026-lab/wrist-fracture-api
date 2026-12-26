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
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pediafracture-admin' } });
/** Readable name of each analysis mode. Shown by the Scans page and the scan drawer. */
export const MODE_LABEL = {
    fracture: 'Fracture detection',
    bone_age: 'Bone age',
    both: 'Fracture + bone age',
    fusion: 'Fusion AI · fracture type',
};
// Did a scan run this model? Used by Scans.tsx and ScanDrawer.tsx to show
// "Not run" instead of an empty result.
export const runsFracture = (m) => m !== 'bone_age';
export const runsBoneAge = (m) => m !== 'fracture';
/** Short name of each answer, for pills and counts. */
export const VERDICT_LABEL = {
    correct: 'Right',
    false_alarm: 'False alarm',
    missed: 'Missed fracture',
    wrong_place: 'Wrong place',
};
/** The answers that fit what the AI said: a suggested fracture can be right, a false alarm or in the
 * wrong place; "no fracture" can be right or a missed fracture. Same rule as the server. */
export const verdictsFor = (fractureSuggested) => fractureSuggested ? ['correct', 'false_alarm', 'wrong_place'] : ['correct', 'missed'];
export const FRACTURE_TYPE_NAMES = {
    physeal: 'Physeal (growth plate)',
    metaphyseal: 'Metaphyseal',
    shaft: 'Shaft (diaphyseal)',
};
/** A failed server call with its HTTP status. App.tsx reads the status (401/403/503)
 * to decide what to show; pages show the message. */
export class ApiError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
/**
 * Sends one request to the analysis server with the admin's token (GET unless a method is given;
 * a body is sent as JSON). Result goes to: the `api` functions below, and from them to the
 * calling page. A non-200 answer is thrown as ApiError.
 */
async function request(path, init) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token)
        throw new ApiError(401, 'Not signed in');
    const headers = { Authorization: `Bearer ${token}` };
    if (init?.body !== undefined)
        headers['Content-Type'] = 'application/json';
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
    return res.json();
}
/**
 * One function per server route. Each returns its JSON to the page that called it:
 *   me -> App.tsx (admin check)      users -> Users.tsx      scans -> Scans.tsx
 *   modelStats -> AiModel.tsx        scan, saveFeedback, clearFeedback -> ScanDrawer.tsx
 */
export const api = {
    me: () => request('/admin/api/me'),
    users: () => request('/admin/api/users'),
    scans: (params) => {
        const q = new URLSearchParams({ limit: String(params.limit), offset: String(params.offset) });
        if (params.review)
            q.set('review', params.review);
        if (params.status)
            q.set('status', params.status);
        if (params.userId)
            q.set('user_id', params.userId);
        if (params.model)
            q.set('model', params.model);
        return request(`/admin/api/scans?${q}`);
    },
    modelStats: (model) => request(`/admin/api/models/${model}/stats`),
    scan: (id) => request(`/admin/api/scans/${encodeURIComponent(id)}`),
    saveFeedback: (id, body) => request(`/admin/api/scans/${encodeURIComponent(id)}/feedback`, { method: 'POST', body }),
    clearFeedback: (id) => request(`/admin/api/scans/${encodeURIComponent(id)}/feedback`, { method: 'DELETE' }),
};
/** Months -> "7y 3m". Used wherever an age is shown (Scans, ScanDrawer, AiModel). */
export function formatMonths(months) {
    if (months == null)
        return 'Not available';
    const m = Math.round(Number(months));
    return `${Math.floor(m / 12)}y ${m % 12}m`;
}
/** A date -> "5 min ago" / "3 d ago". Used by the "When" column of the Scans table. */
export function relativeTime(iso) {
    if (!iso)
        return 'Never';
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1)
        return 'Just now';
    if (min < 60)
        return `${min} min ago`;
    const h = Math.round(min / 60);
    if (h < 24)
        return `${h} h ago`;
    const d = Math.round(h / 24);
    return d < 30 ? `${d} d ago` : formatDate(iso);
}
/** A date -> a short readable date. Used by the Users page, the scan drawer and relativeTime(). */
export function formatDate(iso) {
    if (!iso)
        return 'Never';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? 'Unknown'
        : d.toLocaleDateString(undefined, { dateStyle: "medium" });
}
