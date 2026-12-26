import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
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
import { FRACTURE_TYPE_NAMES, MODE_LABEL, VERDICT_LABEL, api, formatDate, formatMonths, runsBoneAge, runsFracture, verdictsFor, } from '../api';
import { FindingPill, ReviewPill, StatusPill } from './Pills';
const DEFAULT_DISCLAIMER = 'AI-assisted finding. Decision support only, not a diagnosis.';
export function ScanDrawer({ scanId, onClose, onReviewed }) {
    const [detail, setDetail] = useState(null);
    const [error, setError] = useState(null);
    // Load the scan whenever a different row is opened; Escape closes the drawer.
    // `live` stops a slow answer from an earlier scan overwriting the current one.
    useEffect(() => {
        let live = true;
        setDetail(null);
        setError(null);
        api.scan(scanId).then((d) => live && setDetail(d), (e) => live && setError(e.message));
        const onKey = (e) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => {
            live = false;
            window.removeEventListener('keydown', onKey);
        };
    }, [scanId, onClose]);
    // r = the saved AI result (null when the analysis did not finish); mode = which models ran.
    const r = detail?.result;
    const mode = detail?.scan.analysis_mode ?? r?.analysis_mode ?? 'both';
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "drawer-backdrop", onClick: onClose }), _jsxs("aside", { className: "drawer", role: "dialog", "aria-modal": "true", "aria-label": "Scan details", children: [_jsxs("div", { className: "drawer-head", children: [_jsx("h2", { children: "Scan details" }), _jsx("button", { className: "btn", onClick: onClose, children: "Close" })] }), error && _jsx("div", { className: "banner banner-error", children: error }), !detail && !error && _jsx("div", { className: "center", children: _jsx("div", { className: "spinner" }) }), detail && (_jsxs(_Fragment, { children: [_jsx("div", { className: "xray", children: detail.image_url ? (_jsxs(_Fragment, { children: [_jsx("img", { src: detail.image_url, alt: "Wrist X-ray" }), (r?.detections ?? []).map((d, i) => {
                                            const [x1, y1, x2, y2] = d.box_normalized;
                                            return (_jsx("div", { className: "box", style: { left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }, children: _jsxs("span", { children: [d.label, " ", Math.round(d.confidence * 100), "%"] }) }, i));
                                        })] })) : (_jsx("div", { className: "empty", children: "Image not available" })) }), _jsxs("dl", { className: "kv", children: [_jsx("dt", { children: "Status" }), _jsx("dd", { children: _jsx(StatusPill, { status: detail.scan.status }) }), _jsx("dt", { children: "Analysis" }), _jsx("dd", { children: MODE_LABEL[mode] })] }), _jsxs("section", { className: "drawer-block", children: [_jsx("h3", { className: "drawer-section", children: "Fracture detection \u00B7 YOLOv8" }), runsFracture(mode) ? (_jsxs("dl", { className: "kv", children: [_jsx("dt", { children: "AI-assisted finding" }), _jsx("dd", { children: _jsx(FindingPill, { fracture: r?.fracture_detected ?? null, confidence: r?.confidence ?? null }) }), r?.fracture_detected === true ? (_jsxs(_Fragment, { children: [_jsx("dt", { children: "Fracture type (Fusion AI estimate)" }), _jsx("dd", { children: r.fracture_type ? FRACTURE_TYPE_NAMES[r.fracture_type] : 'Not available for this scan' })] })) : null, _jsx("dt", { children: "Regions found" }), _jsx("dd", { className: "num", children: r ? (r.detections ?? []).length : 'Not available' }), _jsx("dt", { children: "Top confidence" }), _jsx("dd", { className: "num", children: r?.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'Not available' })] })) : _jsx("p", { className: "muted", children: "Not run for this scan." })] }), runsFracture(mode) && r && r.fracture_detected != null ? (_jsx(ReviewBlock, { scanId: scanId, fractureSuggested: r.fracture_detected, fractureType: r.fracture_type ?? null, saved: detail.feedback, onSaved: (f) => {
                                    setDetail({ ...detail, feedback: f });
                                    onReviewed?.();
                                } }, scanId)) : null, _jsxs("section", { className: "drawer-block", children: [_jsx("h3", { className: "drawer-section", children: "Bone age \u00B7 EfficientNet-B3" }), runsBoneAge(mode) ? (_jsxs("dl", { className: "kv", children: [_jsx("dt", { children: "Estimated bone age" }), _jsx("dd", { className: "num", children: formatMonths(r?.bone_age_months) }), _jsx("dt", { children: "Actual age" }), _jsx("dd", { className: "num", children: formatMonths(detail.patient?.age_months) })] })) : _jsx("p", { className: "muted", children: "Not run for this scan." })] }), _jsxs("section", { className: "drawer-block", children: [_jsx("h3", { className: "drawer-section", children: "Patient and scan" }), _jsxs("dl", { className: "kv", children: [_jsx("dt", { children: "Patient code" }), _jsx("dd", { children: detail.patient?.patient_code || 'None' }), _jsx("dt", { children: "Patient age" }), _jsx("dd", { className: "num", children: formatMonths(detail.patient?.age_months) }), _jsx("dt", { children: "Gender" }), _jsx("dd", { children: detail.patient?.gender === 'F' ? 'Female' : detail.patient?.gender === 'M' ? 'Male' : 'Unknown' }), _jsx("dt", { children: "User" }), _jsx("dd", { children: detail.user_email ?? 'Unknown' }), _jsx("dt", { children: "Created" }), _jsx("dd", { children: formatDate(detail.scan.created_at) }), _jsx("dt", { children: "Scan ID" }), _jsx("dd", { className: "num muted", style: { wordBreak: 'break-all' }, children: detail.scan.id })] })] }), _jsx("p", { className: "disclaimer", children: r?.clinical_disclaimer || DEFAULT_DISCLAIMER })] }))] })] }));
}
// What each answer means, shown under the buttons so admins pick the same way.
const VERDICT_HELP = {
    correct: 'The AI got it right.',
    false_alarm: 'There is no fracture on this X-ray.',
    missed: 'There is a fracture the AI did not find.',
    wrong_place: 'There is a fracture, but the boxes are not on it.',
};
/**
 * "Was the AI right?" — the admin's review of this scan's fracture finding. Shows the saved review
 * with Edit and Clear, or the answer buttons, the fracture type question (Fusion AI scans) and a note.
 */
function ReviewBlock({ scanId, fractureSuggested, fractureType, saved, onSaved }) {
    const [editing, setEditing] = useState(!saved);
    const [verdict, setVerdict] = useState(saved?.verdict ?? null);
    const [typeCorrect, setTypeCorrect] = useState(saved?.type_correct ?? null);
    const [note, setNote] = useState(saved?.note ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const askType = !!fractureType && (verdict === 'correct' || verdict === 'wrong_place');
    const save = async () => {
        if (!verdict)
            return;
        setBusy(true);
        setError(null);
        try {
            const { feedback } = await api.saveFeedback(scanId, { verdict, type_correct: askType ? typeCorrect : null, note: note.trim() || null });
            onSaved(feedback);
            setEditing(false);
        }
        catch (e) {
            setError(e.message);
        }
        finally {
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
        }
        catch (e) {
            setError(e.message);
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("section", { className: "drawer-block review-block", children: [_jsx("h3", { className: "drawer-section", children: "Admin review" }), error && _jsx("div", { className: "banner banner-error", children: error }), saved && !editing ? (_jsxs(_Fragment, { children: [_jsxs("dl", { className: "kv", children: [_jsx("dt", { children: "Was the AI right?" }), _jsx("dd", { children: _jsx(ReviewPill, { verdict: saved.verdict }) }), saved.type_correct != null ? (_jsxs(_Fragment, { children: [_jsx("dt", { children: "Fracture type" }), _jsx("dd", { children: saved.type_correct ? 'Right' : 'Wrong' })] })) : null, saved.note ? (_jsxs(_Fragment, { children: [_jsx("dt", { children: "Note" }), _jsx("dd", { className: "review-note", children: saved.note })] })) : null, _jsx("dt", { children: "Reviewed" }), _jsxs("dd", { children: [saved.reviewed_by_email ?? 'An admin', " \u00B7 ", formatDate(saved.reviewed_at)] })] }), _jsxs("div", { className: "toolbar review-actions", children: [_jsx("button", { className: "btn", onClick: () => setEditing(true), disabled: busy, children: "Edit review" }), _jsx("button", { className: "btn", onClick: clear, disabled: busy, children: "Clear review" })] })] })) : (_jsxs(_Fragment, { children: [_jsxs("p", { className: "review-q", children: ["Was the AI right? It suggested ", fractureSuggested ? 'a fracture' : 'no fracture', "."] }), _jsx("div", { className: "toolbar", role: "group", "aria-label": "Was the AI right?", children: verdictsFor(fractureSuggested).map((v) => (_jsx("button", { className: "chip", "aria-pressed": verdict === v, onClick: () => setVerdict(v), children: VERDICT_LABEL[v] }, v))) }), verdict ? _jsx("p", { className: "muted review-help", children: VERDICT_HELP[verdict] }) : null, askType ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "review-q", children: ["Was the fracture type right? The AI said ", FRACTURE_TYPE_NAMES[fractureType] ?? fractureType, "."] }), _jsx("div", { className: "toolbar", role: "group", "aria-label": "Was the fracture type right?", children: [[true, 'Yes'], [false, 'No'], [null, 'Not sure']].map(([v, label]) => (_jsx("button", { className: "chip", "aria-pressed": typeCorrect === v, onClick: () => setTypeCorrect(v), children: label }, label))) })] })) : null, _jsx("label", { className: "review-q", htmlFor: `note-${scanId}`, children: "Note (optional)" }), _jsx("textarea", { id: `note-${scanId}`, className: "textarea", maxLength: 500, rows: 2, value: note, placeholder: "For example: the break is in the distal radius", onChange: (e) => setNote(e.target.value) }), _jsxs("div", { className: "toolbar review-actions", children: [_jsx("button", { className: "btn btn-primary", onClick: save, disabled: !verdict || busy, children: busy ? 'Saving…' : 'Save review' }), saved ? _jsx("button", { className: "btn", onClick: () => setEditing(false), disabled: busy, children: "Cancel" }) : null] })] }))] }));
}
