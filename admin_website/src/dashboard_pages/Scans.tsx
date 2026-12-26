/**
 * Scans page — table of X-ray scans, 25 per page.
 *
 * FLOW: filter + page offset -> api.scans() (GET /admin/api/scans) -> `rows` ->
 * table. Clicking a row passes its id to <ScanDrawer />. Used on its own from
 * the sidebar and inside AiModel.tsx (which fixes the model filter). The Review chips
 * filter by admin review (not reviewed yet, reviewed, marked wrong).
 */
import { useCallback, useEffect, useState } from 'react';
import { MODE_LABEL, api, formatMonths, relativeTime, runsBoneAge, runsFracture, type ReviewFilter, type ScanRow, type ScanStatus } from '../api';
import { FindingPill, ReviewPill, StatusPill } from '../dashboard_components/Pills';
import { ScanDrawer } from '../dashboard_components/ScanDrawer';

const PAGE = 25;

/** What the table is filtered by. Owned by the parent (App.tsx or AiModel.tsx) and changed through onFilter. */
export interface ScanFilter {
  status?: ScanStatus;
  userId?: string;
  userLabel?: string;
  /** Only scans that ran this model (a "both" scan counts for both). */
  model?: 'fracture' | 'bone_age' | 'fusion';
  /** Admin review: not reviewed yet, reviewed, or marked wrong. */
  review?: ReviewFilter;
}

const REVIEW_CHIPS: { value: ReviewFilter | undefined; label: string }[] = [
  { value: undefined, label: 'All' },
  { value: 'unreviewed', label: 'Not reviewed' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'wrong', label: 'AI wrong' },
];

export function Scans({
  tick,
  filter,
  onFilter,
}: {
  tick: number;
  filter: ScanFilter;
  onFilter: (f: ScanFilter) => void;
}) {
  const [rows, setRows] = useState<ScanRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const closeDrawer = useCallback(() => setOpenId(null), []);
  // Bumped after a review is saved in the drawer, so the Review column reloads.
  const [reload, setReload] = useState(0);
  const reviewed = useCallback(() => setReload((n) => n + 1), []);

  // A new filter starts again from the first page.
  useEffect(() => setOffset(0), [filter.status, filter.userId, filter.model, filter.review]);

  // Load one page of scans whenever the filter, the page or the Refresh counter (`tick`) changes.
  useEffect(() => {
    let live = true;
    api.scans({ status: filter.status, userId: filter.userId, model: filter.model, review: filter.review, limit: PAGE, offset }).then(
      (d) => { if (live) { setRows(d.scans); setTotal(d.total); setError(null); } },
      (e: Error) => live && setError(e.message)
    );
    return () => { live = false; };
  }, [tick, reload, filter.status, filter.userId, filter.model, filter.review, offset]);

  return (
    <section className="card">
      <div className="toolbar" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{filter.model ? 'Scans that ran this model' : 'Scans'} <span className="muted num">({total})</span></h2>
        <div className="toolbar">
          {filter.userId && (
            <span className="pill pill-neutral">
              {filter.userLabel}
              <button className="linkish" aria-label="Clear user filter" onClick={() => onFilter({ status: filter.status, model: filter.model, review: filter.review })}>✕</button>
            </span>
          )}
          <label className="sr-only" htmlFor="status-filter">Status</label>
          <select
            id="status-filter"
            className="select"
            value={filter.status ?? ''}
            onChange={(e) => onFilter({ ...filter, status: (e.target.value || undefined) as ScanStatus | undefined })}>
            <option value="">All statuses</option>
            <option value="completed">Completed</option>
            <option value="analyzing">Analyzing</option>
            <option value="uploaded">Uploaded</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>
      {filter.model !== 'bone_age' && (
        <div className="toolbar review-filter" role="group" aria-label="Admin review">
          <span className="muted">Review:</span>
          {REVIEW_CHIPS.map((c) => (
            <button key={c.label} className="chip" aria-pressed={filter.review === c.value} onClick={() => onFilter({ ...filter, review: c.value })}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      {error && <div className="banner banner-error">{error}</div>}
      {!rows && !error && <div className="center"><div className="spinner" /></div>}
      {rows && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>When</th><th>User</th><th>Patient</th><th>Analysis</th><th>Status</th><th>Fracture detection · review</th><th>Bone age</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className="clickable"
                  tabIndex={0}
                  onClick={() => setOpenId(r.id)}
                  onKeyDown={(e) => e.key === 'Enter' && setOpenId(r.id)}>
                  <td title={r.created_at}>{relativeTime(r.created_at)}</td>
                  <td>{r.user_email ?? <span className="muted">Unknown</span>}</td>
                  <td>
                    <div>{r.patient_code || <span className="muted">No code</span>}</div>
                    <div className="muted num">
                      {r.patient_age_months != null ? formatMonths(r.patient_age_months) : '?'} · {r.patient_gender ?? '?'}
                    </div>
                  </td>
                  <td>{MODE_LABEL[r.analysis_mode ?? 'both']}</td>
                  <td><StatusPill status={r.status} /></td>
                  <td>
                    <FindingPill fracture={r.fracture_detected} confidence={r.confidence} notRun={!runsFracture(r.analysis_mode)} />
                    {/* The admin review sits under the finding it judges, so the table needs no extra column. */}
                    {r.fracture_detected != null ? (
                      <div className="review-line">
                        {r.review_verdict ? <ReviewPill verdict={r.review_verdict} /> : <span className="muted">Not reviewed</span>}
                      </div>
                    ) : null}
                  </td>
                  <td className="num">
                    {!runsBoneAge(r.analysis_mode) ? <span className="muted">Not run</span>
                      : r.bone_age_months != null ? formatMonths(r.bone_age_months) : <span className="muted">n/a</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <div className="empty">{filter.review ? 'No scans match this review filter.' : 'No scans yet.'}</div>}
        </div>
      )}
      {total > PAGE && (
        <div className="pager">
          <span className="num">{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
          <div className="toolbar">
            <button className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</button>
            <button className="btn" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</button>
          </div>
        </div>
      )}
      {openId && <ScanDrawer scanId={openId} onClose={closeDrawer} onReviewed={reviewed} />}
    </section>
  );
}
