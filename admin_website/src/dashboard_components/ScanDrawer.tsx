/**
 * ScanDrawer — the side panel with everything about one scan.
 *
 * FLOW: Scans.tsx passes the clicked scan's id -> api.scan(id) asks the server
 * (GET /admin/api/scans/{id}) -> the X-ray with fracture boxes, both AI results
 * and the patient details are shown here. onClose tells Scans.tsx to hide it.
 * <ReviewBlock /> lets the admin mark the fracture finding right or wrong:
 * api.saveFeedback / api.clearFeedback (POST/DELETE /admin/api/scans/{id}/feedback) ->
 * onReviewed tells Scans.tsx to reload its table so the Review column updates.
 */
import { useEffect, useState } from 'react';
import {
  FRACTURE_TYPE_NAMES, MODE_LABEL, VERDICT_LABEL, api, formatDate, formatMonths, runsBoneAge, runsFracture, verdictsFor,
  type Feedback, type ScanDetail, type Verdict,
} from '../api';
import { FindingPill, ReviewPill, StatusPill } from './Pills';

const DEFAULT_DISCLAIMER = 'AI-assisted finding. Decision support only, not a diagnosis.';

export function ScanDrawer({ scanId, onClose, onReviewed }: { scanId: string; onClose: () => void; onReviewed?: () => void }) {
  const [detail, setDetail] = useState<ScanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load the scan whenever a different row is opened; Escape closes the drawer.
  // `live` stops a slow answer from an earlier scan overwriting the current one.
  useEffect(() => {
    let live = true;
    setDetail(null);
    setError(null);
    api.scan(scanId).then(
      (d) => live && setDetail(d),
      (e: Error) => live && setError(e.message)
    );
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      live = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [scanId, onClose]);

  // r = the saved AI result (null when the analysis did not finish); mode = which models ran.
  const r = detail?.result;
  const mode = detail?.scan.analysis_mode ?? r?.analysis_mode ?? 'both';
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Scan details">
        <div className="drawer-head">
          <h2>Scan details</h2>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        {!detail && !error && <div className="center"><div className="spinner" /></div>}
        {detail && (
          <>
            <div className="xray">
              {detail.image_url ? (
                <>
                  <img src={detail.image_url} alt="Wrist X-ray" />
                  {(r?.detections ?? []).map((d, i) => {
                    const [x1, y1, x2, y2] = d.box_normalized;
                    return (
                      <div
                        key={i}
                        className="box"
                        style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }}>
                        <span>{d.label} {Math.round(d.confidence * 100)}%</span>
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className="empty">Image not available</div>
              )}
            </div>
            <dl className="kv">
              <dt>Status</dt><dd><StatusPill status={detail.scan.status} /></dd>
              <dt>Analysis</dt><dd>{MODE_LABEL[mode]}</dd>
            </dl>
            <section className="drawer-block">
              <h3 className="drawer-section">Fracture detection · YOLOv8</h3>
              {runsFracture(mode) ? (
                <dl className="kv">
                  <dt>AI-assisted finding</dt><dd><FindingPill fracture={r?.fracture_detected ?? null} confidence={r?.confidence ?? null} /></dd>
                  {r?.fracture_detected === true ? (
                    <>
                      <dt>Fracture type (Fusion AI estimate)</dt>
                      <dd>{r.fracture_type ? FRACTURE_TYPE_NAMES[r.fracture_type] : 'Not available for this scan'}</dd>
                    </>
                  ) : null}
                  <dt>Regions found</dt><dd className="num">{r ? (r.detections ?? []).length : 'Not available'}</dd>
                  <dt>Top confidence</dt><dd className="num">{r?.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'Not available'}</dd>
                </dl>
              ) : <p className="muted">Not run for this scan.</p>}
            </section>
            {runsFracture(mode) && r && r.fracture_detected != null ? (
              <ReviewBlock
                key={scanId}
                scanId={scanId}
                fractureSuggested={r.fracture_detected}
                fractureType={r.fracture_type ?? null}
                saved={detail.feedback}
                onSaved={(f) => {
                  setDetail({ ...detail, feedback: f });
                  onReviewed?.();
                }}
              />
            ) : null}
            <section className="drawer-block">
              <h3 className="drawer-section">Bone age · EfficientNet-B3</h3>
              {runsBoneAge(mode) ? (
                <dl className="kv">
                  <dt>Estimated bone age</dt><dd className="num">{formatMonths(r?.bone_age_months)}</dd>
                  <dt>Actual age</dt><dd className="num">{formatMonths(detail.patient?.age_months)}</dd>
                </dl>
              ) : <p className="muted">Not run for this scan.</p>}
            </section>
            <section className="drawer-block">
              <h3 className="drawer-section">Patient and scan</h3>
              <dl className="kv">
                <dt>Patient code</dt><dd>{detail.patient?.patient_code || 'None'}</dd>
                <dt>Patient age</dt><dd className="num">{formatMonths(detail.patient?.age_months)}</dd>
                <dt>Gender</dt><dd>{detail.patient?.gender === 'F' ? 'Female' : detail.patient?.gender === 'M' ? 'Male' : 'Unknown'}</dd>
                <dt>User</dt><dd>{detail.user_email ?? 'Unknown'}</dd>
                <dt>Created</dt><dd>{formatDate(detail.scan.created_at)}</dd>
                <dt>Scan ID</dt><dd className="num muted" style={{ wordBreak: 'break-all' }}>{detail.scan.id}</dd>
              </dl>
            </section>
            <p className="disclaimer">{r?.clinical_disclaimer || DEFAULT_DISCLAIMER}</p>
          </>
        )}
      </aside>
    </>
  );
}

// What each answer means, shown under the buttons so admins pick the same way.
const VERDICT_HELP: Record<Verdict, string> = {
  correct: 'The AI got it right.',
  false_alarm: 'There is no fracture on this X-ray.',
  missed: 'There is a fracture the AI did not find.',
  wrong_place: 'There is a fracture, but the boxes are not on it.',
};

/**
 * "Was the AI right?" — the admin's review of this scan's fracture finding. Shows the saved review
 * with Edit and Clear, or the answer buttons, the fracture type question (Fusion AI scans) and a note.
 */
function ReviewBlock({ scanId, fractureSuggested, fractureType, saved, onSaved }: {
  scanId: string;
  fractureSuggested: boolean;
  fractureType: string | null;
  saved: Feedback | null;
  onSaved: (f: Feedback | null) => void;
}) {
  const [editing, setEditing] = useState(!saved);
  const [verdict, setVerdict] = useState<Verdict | null>(saved?.verdict ?? null);
  const [typeCorrect, setTypeCorrect] = useState<boolean | null>(saved?.type_correct ?? null);
  const [note, setNote] = useState(saved?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const askType = !!fractureType && (verdict === 'correct' || verdict === 'wrong_place');

  const save = async () => {
    if (!verdict) return;
    setBusy(true);
    setError(null);
    try {
      const { feedback } = await api.saveFeedback(scanId, { verdict, type_correct: askType ? typeCorrect : null, note: note.trim() || null });
      onSaved(feedback);
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.clearFeedback(scanId);
      onSaved(null);
      setVerdict(null);
      setTypeCorrect(null);
      setNote('');
      setEditing(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="drawer-block review-block">
      <h3 className="drawer-section">Admin review</h3>
      {error && <div className="banner banner-error">{error}</div>}
      {saved && !editing ? (
        <>
          <dl className="kv">
            <dt>Was the AI right?</dt><dd><ReviewPill verdict={saved.verdict} /></dd>
            {saved.type_correct != null ? (<><dt>Fracture type</dt><dd>{saved.type_correct ? 'Right' : 'Wrong'}</dd></>) : null}
            {saved.note ? (<><dt>Note</dt><dd className="review-note">{saved.note}</dd></>) : null}
            <dt>Reviewed</dt><dd>{saved.reviewed_by_email ?? 'An admin'} · {formatDate(saved.reviewed_at)}</dd>
          </dl>
          <div className="toolbar review-actions">
            <button className="btn" onClick={() => setEditing(true)} disabled={busy}>Edit review</button>
            <button className="btn" onClick={clear} disabled={busy}>Clear review</button>
          </div>
        </>
      ) : (
        <>
          <p className="review-q">
            Was the AI right? It suggested {fractureSuggested ? 'a fracture' : 'no fracture'}.
          </p>
          <div className="toolbar" role="group" aria-label="Was the AI right?">
            {verdictsFor(fractureSuggested).map((v) => (
              <button key={v} className="chip" aria-pressed={verdict === v} onClick={() => setVerdict(v)}>{VERDICT_LABEL[v]}</button>
            ))}
          </div>
          {verdict ? <p className="muted review-help">{VERDICT_HELP[verdict]}</p> : null}
          {askType ? (
            <>
              <p className="review-q">Was the fracture type right? The AI said {FRACTURE_TYPE_NAMES[fractureType as keyof typeof FRACTURE_TYPE_NAMES] ?? fractureType}.</p>
              <div className="toolbar" role="group" aria-label="Was the fracture type right?">
                {([[true, 'Yes'], [false, 'No'], [null, 'Not sure']] as const).map(([v, label]) => (
                  <button key={label} className="chip" aria-pressed={typeCorrect === v} onClick={() => setTypeCorrect(v)}>{label}</button>
                ))}
              </div>
            </>
          ) : null}
          <label className="review-q" htmlFor={`note-${scanId}`}>Note (optional)</label>
          <textarea
            id={`note-${scanId}`}
            className="textarea"
            maxLength={500}
            rows={2}
            value={note}
            placeholder="For example: the break is in the distal radius"
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="toolbar review-actions">
            <button className="btn btn-primary" onClick={save} disabled={!verdict || busy}>{busy ? 'Saving…' : 'Save review'}</button>
            {saved ? <button className="btn" onClick={() => setEditing(false)} disabled={busy}>Cancel</button> : null}
          </div>
        </>
      )}
    </section>
  );
}
