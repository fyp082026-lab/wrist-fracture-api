/**
 * Small coloured labels ("pills") reused by the Scans table and the scan drawer.
 * They only turn values already loaded from the server into readable badges.
 */
import { VERDICT_LABEL, type ScanStatus, type Verdict } from '../api';

// Colour, icon and text for each scan status. Colours match the app's status chips:
// completed green, in progress (uploaded / analyzing) amber, failed neutral grey,
// so red only ever means "fracture suggested".
const STATUS: Record<ScanStatus, { cls: string; icon: string; label: string }> = {
  completed: { cls: 'pill-good', icon: '✓', label: 'Completed' },
  analyzing: { cls: 'pill-warn', icon: '◔', label: 'Analyzing' },
  uploaded: { cls: 'pill-warn', icon: '↑', label: 'Uploaded' },
  failed: { cls: 'pill-neutral', icon: '✕', label: 'Failed' },
};

/** Badge for a scan's status. Used by Scans.tsx and ScanDrawer.tsx. */
export function StatusPill({ status }: { status: ScanStatus }) {
  const s = STATUS[status] ?? STATUS.uploaded;
  return (
    <span className={`pill ${s.cls}`}>
      <span aria-hidden>{s.icon}</span>
      {s.label}
    </span>
  );
}

// Fracture findings under 65% are labelled "lower confidence" (same value as the server and the app).
export const LOW_CONFIDENCE_THRESHOLD = 0.65;

/** AI-assisted finding wording only: never "diagnosis" or "confirmed". */
export function FindingPill({
  fracture,
  confidence,
  notRun = false,
}: {
  fracture: boolean | null;
  confidence: number | null;
  /** The scan did not run fracture detection (bone age only). */
  notRun?: boolean;
}) {
  if (notRun) return <span className="muted">Not run</span>;
  if (fracture == null) return <span className="muted">No result</span>;
  if (!fracture) {
    return (
      <span className="pill pill-good">
        <span aria-hidden>○</span>No fracture suggested
      </span>
    );
  }
  if (confidence != null && confidence < LOW_CONFIDENCE_THRESHOLD) {
    return (
      <span className="pill pill-warn">
        <span aria-hidden>!</span>Fracture, lower confidence
      </span>
    );
  }
  return (
    <span className="pill pill-bad">
      <span aria-hidden>▲</span>Fracture suggested
    </span>
  );
}

/** Badge for an admin's review of the fracture finding: green for right, amber for each kind of
 * mistake (red stays for "fracture suggested"). Used by Scans.tsx and ScanDrawer.tsx. */
export function ReviewPill({ verdict }: { verdict: Verdict }) {
  const right = verdict === 'correct';
  return (
    <span className={`pill ${right ? 'pill-good' : 'pill-warn'}`}>
      <span aria-hidden>{right ? '✓' : '✕'}</span>
      {VERDICT_LABEL[verdict]}
    </span>
  );
}
