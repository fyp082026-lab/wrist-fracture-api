import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * AI model page — one page per model (fracture detection, bone age).
 *
 * FLOW: training facts come from models.ts (fixed text and numbers); live numbers
 * come from api.modelStats() (GET /admin/api/models/{model}/stats) and are passed
 * to <FractureLive />, <BoneAgeLive /> or <FusionLive />; the model's scans are listed by <Scans />.
 * Fracture models also show <ReviewCard />: how the AI did on the scans admins marked right or wrong.
 */
import { useEffect, useState } from 'react';
import { FRACTURE_TYPE_NAMES, api } from '../api';
import { MODELS } from '../models';
import { Scans } from './Scans';
/** One AI model on its own: training accuracy, live numbers, review notes and its scans. */
export function AiModel({ id, tick }) {
    const card = MODELS[id];
    const [stats, setStats] = useState(null);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState({ model: id });
    // Switching to another model: reset the scan filter and clear the old numbers.
    useEffect(() => {
        setFilter({ model: id });
        setStats(null);
        setError(null);
    }, [id]);
    // Load the live numbers. Reloads on Refresh (`tick`).
    useEffect(() => {
        let live = true;
        api.modelStats(id).then((s) => live && setStats(s), (e) => live && setError(e.message));
        return () => { live = false; };
    }, [id, tick]);
    return (_jsxs("div", { className: "model-page", children: [_jsx(Overview, { card: card }), _jsxs("section", { className: "card", children: [_jsx("h2", { children: card.metricsTitle }), _jsx("div", { className: "grid-tiles", children: card.metrics.map((m) => _jsx(Tile, { ...m }, m.label)) }), _jsx("h3", { className: "drawer-section", children: card.breakdownTitle }), _jsx("ul", { className: "rules model-breakdown", children: card.breakdown.map((b) => (_jsxs("li", { children: [_jsx("span", { children: b.label }), _jsxs("span", { children: [_jsx("strong", { className: "num", children: b.value }), b.note ? _jsxs("span", { className: "muted", children: [" \u00B7 ", b.note] }) : null] })] }, b.label))) })] }), _jsxs("section", { className: "card", children: [_jsx("h2", { children: "Live results in this app" }), _jsx("p", { className: "muted section-lead", children: "Every scan that ran this model, including scans that ran both models. These are not accuracy figures: the app does not know the true answer for real patients." }), error && _jsx("div", { className: "banner banner-error", children: error }), !stats && !error && _jsx("div", { className: "center", style: { minHeight: 120 }, children: _jsx("div", { className: "spinner" }) }), stats?.model === 'fracture' && _jsx(FractureLive, { s: stats }), stats?.model === 'bone_age' && _jsx(BoneAgeLive, { s: stats }), stats?.model === 'fusion' && _jsx(FusionLive, { s: stats })] }), stats && stats.model !== 'bone_age' && stats.review ? (_jsx(ReviewCard, { r: stats.review, cut: Math.round(stats.low_confidence_threshold * 100), showType: stats.model === 'fusion', onShowWrong: () => setFilter({ model: id, review: 'wrong' }), onShowUnreviewed: () => setFilter({ model: id, review: 'unreviewed' }) })) : null, _jsxs("div", { className: "two-col model-notes", children: [_jsxs("section", { className: "card", children: [_jsx("h2", { children: "Suggestions" }), _jsx("ol", { className: "suggestions", children: card.suggestions.map((s) => (_jsxs("li", { children: [_jsx("strong", { children: s.title }), _jsx("p", { children: s.body })] }, s.title))) })] }), _jsxs("section", { className: "card", children: [_jsx("h2", { children: "Limitations" }), _jsx("ul", { className: "limits", children: card.limitations.map((l) => _jsx("li", { children: l }, l)) })] })] }), filter.model && _jsx(Scans, { tick: tick, filter: filter, onFilter: (f) => setFilter({ ...f, model: id }) })] }));
}
/** Top card: what the model is, its training data and how it was trained. Data from models.ts. */
function Overview({ card }) {
    return (_jsxs("section", { className: "card", children: [_jsxs("div", { className: "toolbar", style: { justifyContent: 'space-between', marginBottom: 10 }, children: [_jsx("h2", { style: { margin: 0 }, children: card.architecture }), _jsx("div", { className: "toolbar", children: _jsxs("span", { className: "pill pill-good", children: [_jsx("span", { "aria-hidden": true, children: "\u25CF" }), "In use"] }) })] }), _jsx("p", { className: "model-purpose", children: card.purpose }), _jsxs("dl", { className: "kv", children: [_jsx("dt", { children: "Training data" }), _jsx("dd", { children: card.dataset }), _jsx("dt", { children: "How it was trained" }), _jsx("dd", { children: _jsx("ul", { className: "plain-list", children: card.training.map((t) => _jsx("li", { children: t }, t)) }) })] })] }));
}
/** One number box. Used for the training accuracy and the live counts. */
function Tile({ label, value, sub }) {
    return (_jsxs("div", { className: "metric", children: [_jsx("div", { className: "tile-label", children: label }), _jsx("div", { className: "tile-value num", children: value }), sub && _jsx("div", { className: "tile-sub", children: sub })] }));
}
// "NN% of results" text under a tile (nothing when there are no results yet).
const pct = (n, of) => (of > 0 ? `${Math.round((n / of) * 100)}% of results` : undefined);
/** Live fracture counts from the server. */
function FractureLive({ s }) {
    const done = s.fracture_suggested + s.no_fracture;
    const cut = Math.round(s.low_confidence_threshold * 100);
    return (_jsxs("div", { className: "grid-tiles", children: [_jsx(Tile, { label: "Scans run", value: s.scans, sub: `${s.completed} completed · ${s.failed} failed · ${s.in_progress} in progress` }), _jsx(Tile, { label: "Fracture suggested", value: s.fracture_suggested, sub: pct(s.fracture_suggested, done) }), _jsx(Tile, { label: "No fracture suggested", value: s.no_fracture, sub: pct(s.no_fracture, done) }), _jsx(Tile, { label: `Below ${cut}% (review)`, value: s.lower_confidence, sub: pct(s.lower_confidence, s.fracture_suggested)?.replace('results', 'findings') }), _jsx(Tile, { label: "Average confidence", value: s.mean_confidence != null ? `${Math.round(s.mean_confidence * 100)}%` : 'n/a', sub: "of fracture findings" })] }));
}
/** Live Fusion AI numbers: the fracture counts, then the suggested fracture types. */
function FusionLive({ s }) {
    const types = Object.entries(s.fracture_types).sort((a, b) => b[1] - a[1]);
    const label = (t) => (t === 'not_typed' ? 'Not typed' : FRACTURE_TYPE_NAMES[t] ?? t);
    return (_jsxs(_Fragment, { children: [_jsx(FractureLive, { s: s }), _jsx("h3", { className: "drawer-section", children: "Fracture types suggested" }), types.length === 0 ? (_jsx("p", { className: "muted", children: "No fracture suggested by Fusion AI yet." })) : (_jsx("ul", { className: "rules", children: types.map(([t, n]) => (_jsxs("li", { children: [_jsx("span", { children: label(t) }), _jsx("strong", { className: "num", children: n })] }, t))) }))] }));
}
/** Live bone age counts from the server. */
function BoneAgeLive({ s }) {
    return (_jsxs("div", { className: "grid-tiles", children: [_jsx(Tile, { label: "Scans run", value: s.scans, sub: `${s.completed} completed · ${s.failed} failed · ${s.in_progress} in progress` }), _jsx(Tile, { label: "With an estimate", value: s.with_estimate }), _jsx(Tile, { label: "Average gap to real age", value: s.mean_abs_gap_months != null ? `${s.mean_abs_gap_months.toFixed(1)} mo` : 'n/a', sub: s.mean_gap_months != null ? `on average ${s.mean_gap_months >= 0 ? 'older' : 'younger'} by ${Math.abs(s.mean_gap_months).toFixed(1)} mo` : undefined }), _jsx(Tile, { label: "Within 12 months of real age", value: s.within_12_months, sub: pct(s.within_12_months, s.with_estimate)?.replace('results', 'estimates') })] }));
}
/** "X of Y right (Z%)" for a group of reviews, or a dash when there are none. */
function rightOf(correct, reviewed) {
    return reviewed > 0 ? `${correct} of ${reviewed} right (${Math.round((correct / reviewed) * 100)}%)` : 'No reviews yet';
}
/**
 * Admin review: how often the AI was right on the scans an admin checked, the kinds of mistakes,
 * and the same by the AI's confidence. Numbers from model_stats "review" (analysis_server/admin.py).
 */
function ReviewCard({ r, cut, showType, onShowWrong, onShowUnreviewed }) {
    const wrong = r.false_alarm + r.missed + r.wrong_place;
    return (_jsxs("section", { className: "card", children: [_jsxs("div", { className: "toolbar", style: { justifyContent: 'space-between', marginBottom: 6 }, children: [_jsx("h2", { style: { margin: 0 }, children: "Admin review" }), _jsxs("div", { className: "toolbar", children: [_jsx("button", { className: "btn", onClick: onShowUnreviewed, disabled: r.reviewable - r.reviewed <= 0, children: "Review more scans" }), _jsx("button", { className: "btn", onClick: onShowWrong, disabled: wrong === 0, children: "Show scans marked wrong" })] })] }), _jsx("p", { className: "muted section-lead", children: "Admins mark each finding right or wrong in the scan details. These numbers come only from the scans that were reviewed, so they say more as more scans are checked." }), _jsxs("div", { className: "grid-tiles", children: [_jsx(Tile, { label: "Reviewed", value: r.reviewed, sub: `of ${r.reviewable} finished scans` }), _jsx(Tile, { label: "AI right", value: r.agreement != null ? `${Math.round(r.agreement * 100)}%` : 'n/a', sub: r.reviewed ? `${r.correct} of ${r.reviewed}` : 'No reviews yet' }), _jsx(Tile, { label: "False alarms", value: r.false_alarm, sub: "suggested a fracture, none there" }), _jsx(Tile, { label: "Missed fractures", value: r.missed, sub: "suggested none, one was there" }), _jsx(Tile, { label: "Wrong place", value: r.wrong_place, sub: "fracture there, boxes elsewhere" })] }), _jsx("h3", { className: "drawer-section", children: "By what the AI said" }), _jsxs("ul", { className: "rules model-breakdown", children: [_jsxs("li", { children: [_jsxs("span", { children: ["Fracture, ", cut, "% and above"] }), _jsx("strong", { className: "num", children: rightOf(r.bands.higher.correct, r.bands.higher.reviewed) })] }), _jsxs("li", { children: [_jsxs("span", { children: ["Fracture, below ", cut, "% (lower confidence)"] }), _jsx("strong", { className: "num", children: rightOf(r.bands.lower.correct, r.bands.lower.reviewed) })] }), _jsxs("li", { children: [_jsx("span", { children: "No fracture" }), _jsx("strong", { className: "num", children: rightOf(r.bands.no_fracture.correct, r.bands.no_fracture.reviewed) })] }), showType ? (_jsxs("li", { children: [_jsx("span", { children: "Fracture type" }), _jsx("strong", { className: "num", children: rightOf(r.type_correct, r.type_checked) })] })) : null] })] }));
}
