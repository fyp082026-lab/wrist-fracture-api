/**
 * ScanDrawer — the side panel with everything about one scan.
 *
 * FLOW: Scans.tsx passes the clicked scan's id -> api.scan(id) asks the server
 * (GET /admin/api/scans/{id}) -> the X-ray with fracture boxes, both AI results
 * and the patient details are shown here. onClose tells Scans.tsx to hide it.
 */
import { useEffect, useState } from 'react';
import { FRACTURE_TYPE_NAMES, MODE_LABEL, api, formatDate, formatMonths, runsBoneAge, runsFracture, type ScanDetail } from '../api';
import { FindingPill, StatusPill } from './Pills';

const DEFAULT_DISCLAIMER = 'AI-assisted finding. Decision support only, not a diagnosis.';

export function ScanDrawer({ scanId, onClose }: { scanId: string; onClose: () => void }) {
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
