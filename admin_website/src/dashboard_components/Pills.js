import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Small coloured labels ("pills") reused by the Scans table and the scan drawer.
 * They only turn values already loaded from the server into readable badges.
 */
import { VERDICT_LABEL } from '../api';
// Colour, icon and text for each scan status. Colours match the app's status chips:
// completed green, in progress (uploaded / analyzing) amber, failed neutral grey,
// so red only ever means "fracture suggested".
const STATUS = {
    completed: { cls: 'pill-good', icon: '✓', label: 'Completed' },
    analyzing: { cls: 'pill-warn', icon: '◔', label: 'Analyzing' },
    uploaded: { cls: 'pill-warn', icon: '↑', label: 'Uploaded' },
    failed: { cls: 'pill-neutral', icon: '✕', label: 'Failed' },
};
/** Badge for a scan's status. Used by Scans.tsx and ScanDrawer.tsx. */
export function StatusPill({ status }) {
    const s = STATUS[status] ?? STATUS.uploaded;
    return (_jsxs("span", { className: `pill ${s.cls}`, children: [_jsx("span", { "aria-hidden": true, children: s.icon }), s.label] }));
}
// Fracture findings under 65% are labelled "lower confidence" (same value as the server and the app).
export const LOW_CONFIDENCE_THRESHOLD = 0.65;
/** AI-assisted finding wording only: never "diagnosis" or "confirmed". */
export function FindingPill({ fracture, confidence, notRun = false, }) {
    if (notRun)
        return _jsx("span", { className: "muted", children: "Not run" });
    if (fracture == null)
        return _jsx("span", { className: "muted", children: "No result" });
    if (!fracture) {
        return (_jsxs("span", { className: "pill pill-good", children: [_jsx("span", { "aria-hidden": true, children: "\u25CB" }), "No fracture suggested"] }));
    }
    if (confidence != null && confidence < LOW_CONFIDENCE_THRESHOLD) {
        return (_jsxs("span", { className: "pill pill-warn", children: [_jsx("span", { "aria-hidden": true, children: "!" }), "Fracture, lower confidence"] }));
    }
    return (_jsxs("span", { className: "pill pill-bad", children: [_jsx("span", { "aria-hidden": true, children: "\u25B2" }), "Fracture suggested"] }));
}
/** Badge for an admin's review of the fracture finding: green for right, amber for each kind of
 * mistake (red stays for "fracture suggested"). Used by Scans.tsx and ScanDrawer.tsx. */
export function ReviewPill({ verdict }) {
    const right = verdict === 'correct';
    return (_jsxs("span", { className: `pill ${right ? 'pill-good' : 'pill-warn'}`, children: [_jsx("span", { "aria-hidden": true, children: right ? '✓' : '✕' }), VERDICT_LABEL[verdict]] }));
}
