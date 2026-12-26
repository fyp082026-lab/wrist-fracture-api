import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
/**
 * Scans page — table of X-ray scans, 25 per page.
 *
 * FLOW: filter + page offset -> api.scans() (GET /admin/api/scans) -> `rows` ->
 * table. Clicking a row passes its id to <ScanDrawer />. Used on its own from
 * the sidebar and inside AiModel.tsx (which fixes the model filter). The Review chips
 * filter by admin review (not reviewed yet, reviewed, marked wrong).
 */
import { useCallback, useEffect, useState } from 'react';
import { MODE_LABEL, api, formatMonths, relativeTime, runsBoneAge, runsFracture } from '../api';
import { FindingPill, ReviewPill, StatusPill } from '../dashboard_components/Pills';
import { ScanDrawer } from '../dashboard_components/ScanDrawer';
const PAGE = 25;
const REVIEW_CHIPS = [
    { value: undefined, label: 'All' },
    { value: 'unreviewed', label: 'Not reviewed' },
    { value: 'reviewed', label: 'Reviewed' },
    { value: 'wrong', label: 'AI wrong' },
];
export function Scans({ tick, filter, onFilter, }) {
    const [rows, setRows] = useState(null);
    const [total, setTotal] = useState(0);
    const [offset, setOffset] = useState(0);
    const [error, setError] = useState(null);
    const [openId, setOpenId] = useState(null);
    const closeDrawer = useCallback(() => setOpenId(null), []);
    // Bumped after a review is saved in the drawer, so the Review column reloads.
    const [reload, setReload] = useState(0);
    const reviewed = useCallback(() => setReload((n) => n + 1), []);
    // A new filter starts again from the first page.
    useEffect(() => setOffset(0), [filter.status, filter.userId, filter.model, filter.review]);
    // Load one page of scans whenever the filter, the page or the Refresh counter (`tick`) changes.
    useEffect(() => {
        let live = true;
        api.scans({ status: filter.status, userId: filter.userId, model: filter.model, review: filter.review, limit: PAGE, offset }).then((d) => { if (live) {
            setRows(d.scans);
            setTotal(d.total);
            setError(null);
        } }, (e) => live && setError(e.message));
        return () => { live = false; };
    }, [tick, reload, filter.status, filter.userId, filter.model, filter.review, offset]);
    return (_jsxs("section", { className: "card", children: [_jsxs("div", { className: "toolbar", style: { marginBottom: 14, justifyContent: 'space-between' }, children: [_jsxs("h2", { style: { margin: 0 }, children: [filter.model ? 'Scans that ran this model' : 'Scans', " ", _jsxs("span", { className: "muted num", children: ["(", total, ")"] })] }), _jsxs("div", { className: "toolbar", children: [filter.userId && (_jsxs("span", { className: "pill pill-neutral", children: [filter.userLabel, _jsx("button", { className: "linkish", "aria-label": "Clear user filter", onClick: () => onFilter({ status: filter.status, model: filter.model, review: filter.review }), children: "\u2715" })] })), _jsx("label", { className: "sr-only", htmlFor: "status-filter", children: "Status" }), _jsxs("select", { id: "status-filter", className: "select", value: filter.status ?? '', onChange: (e) => onFilter({ ...filter, status: (e.target.value || undefined) }), children: [_jsx("option", { value: "", children: "All statuses" }), _jsx("option", { value: "completed", children: "Completed" }), _jsx("option", { value: "analyzing", children: "Analyzing" }), _jsx("option", { value: "uploaded", children: "Uploaded" }), _jsx("option", { value: "failed", children: "Failed" })] })] })] }), filter.model !== 'bone_age' && (_jsxs("div", { className: "toolbar review-filter", role: "group", "aria-label": "Admin review", children: [_jsx("span", { className: "muted", children: "Review:" }), REVIEW_CHIPS.map((c) => (_jsx("button", { className: "chip", "aria-pressed": filter.review === c.value, onClick: () => onFilter({ ...filter, review: c.value }), children: c.label }, c.label)))] })), error && _jsx("div", { className: "banner banner-error", children: error }), !rows && !error && _jsx("div", { className: "center", children: _jsx("div", { className: "spinner" }) }), rows && (_jsxs("div", { className: "table-wrap", children: [_jsxs("table", { children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "When" }), _jsx("th", { children: "User" }), _jsx("th", { children: "Patient" }), _jsx("th", { children: "Analysis" }), _jsx("th", { children: "Status" }), _jsx("th", { children: "Fracture detection \u00B7 review" }), _jsx("th", { children: "Bone age" })] }) }), _jsx("tbody", { children: rows.map((r) => (_jsxs("tr", { className: "clickable", tabIndex: 0, onClick: () => setOpenId(r.id), onKeyDown: (e) => e.key === 'Enter' && setOpenId(r.id), children: [_jsx("td", { title: r.created_at, children: relativeTime(r.created_at) }), _jsx("td", { children: r.user_email ?? _jsx("span", { className: "muted", children: "Unknown" }) }), _jsxs("td", { children: [_jsx("div", { children: r.patient_code || _jsx("span", { className: "muted", children: "No code" }) }), _jsxs("div", { className: "muted num", children: [r.patient_age_months != null ? formatMonths(r.patient_age_months) : '?', " \u00B7 ", r.patient_gender ?? '?'] })] }), _jsx("td", { children: MODE_LABEL[r.analysis_mode ?? 'both'] }), _jsx("td", { children: _jsx(StatusPill, { status: r.status }) }), _jsxs("td", { children: [_jsx(FindingPill, { fracture: r.fracture_detected, confidence: r.confidence, notRun: !runsFracture(r.analysis_mode) }), r.fracture_detected != null ? (_jsx("div", { className: "review-line", children: r.review_verdict ? _jsx(ReviewPill, { verdict: r.review_verdict }) : _jsx("span", { className: "muted", children: "Not reviewed" }) })) : null] }), _jsx("td", { className: "num", children: !runsBoneAge(r.analysis_mode) ? _jsx("span", { className: "muted", children: "Not run" })
                                                : r.bone_age_months != null ? formatMonths(r.bone_age_months) : _jsx("span", { className: "muted", children: "n/a" }) })] }, r.id))) })] }), rows.length === 0 && _jsx("div", { className: "empty", children: filter.review ? 'No scans match this review filter.' : 'No scans yet.' })] })), total > PAGE && (_jsxs("div", { className: "pager", children: [_jsxs("span", { className: "num", children: [offset + 1, "\u2013", Math.min(offset + PAGE, total), " of ", total] }), _jsxs("div", { className: "toolbar", children: [_jsx("button", { className: "btn", disabled: offset === 0, onClick: () => setOffset(Math.max(0, offset - PAGE)), children: "Previous" }), _jsx("button", { className: "btn", disabled: offset + PAGE >= total, onClick: () => setOffset(offset + PAGE), children: "Next" })] })] })), openId && _jsx(ScanDrawer, { scanId: openId, onClose: closeDrawer, onReviewed: reviewed })] }));
}
