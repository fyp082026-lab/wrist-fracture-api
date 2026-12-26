/**
 * AI model page — one page per model (fracture detection, bone age).
 *
 * FLOW: training facts come from models.ts (fixed text and numbers); live numbers
 * come from api.modelStats() (GET /admin/api/models/{model}/stats) and are passed
 * to <FractureLive />, <BoneAgeLive /> or <FusionLive />; the model's scans are listed by <Scans />.
 * Fracture models also show <ReviewCard />: how the AI did on the scans admins marked right or wrong.
 */
import { useEffect, useState } from 'react';
import { FRACTURE_TYPE_NAMES, api, type BoneAgeStats, type FractureStats, type FusionStats, type ModelStats, type ReviewStats } from '../api';
import { MODELS, type ModelCard, type ModelId } from '../models';
import { Scans, type ScanFilter } from './Scans';

/** One AI model on its own: training accuracy, live numbers, review notes and its scans. */
export function AiModel({ id, tick }: { id: ModelId; tick: number }) {
  const card = MODELS[id];
  const [stats, setStats] = useState<ModelStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ScanFilter>({ model: id });

  // Switching to another model: reset the scan filter and clear the old numbers.
  useEffect(() => {
    setFilter({ model: id });
    setStats(null);
    setError(null);
  }, [id]);

  // Load the live numbers. Reloads on Refresh (`tick`).
  useEffect(() => {
    let live = true;
    api.modelStats(id).then(
      (s) => live && setStats(s),
      (e: Error) => live && setError(e.message)
    );
    return () => { live = false; };
  }, [id, tick]);

  return (
    <div className="model-page">
      <Overview card={card} />

      <section className="card">
        <h2>{card.metricsTitle}</h2>
        <div className="grid-tiles">
          {card.metrics.map((m) => <Tile key={m.label} {...m} />)}
        </div>
        <h3 className="drawer-section">{card.breakdownTitle}</h3>
        <ul className="rules model-breakdown">
          {card.breakdown.map((b) => (
            <li key={b.label}>
              <span>{b.label}</span>
              <span><strong className="num">{b.value}</strong>{b.note ? <span className="muted"> · {b.note}</span> : null}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Live results in this app</h2>
        <p className="muted section-lead">
          Every scan that ran this model, including scans that ran both models. These are not accuracy figures:
          the app does not know the true answer for real patients.
        </p>
        {error && <div className="banner banner-error">{error}</div>}
        {!stats && !error && <div className="center" style={{ minHeight: 120 }}><div className="spinner" /></div>}
        {stats?.model === 'fracture' && <FractureLive s={stats} />}
        {stats?.model === 'bone_age' && <BoneAgeLive s={stats} />}
        {stats?.model === 'fusion' && <FusionLive s={stats} />}
      </section>

      {stats && stats.model !== 'bone_age' && stats.review ? (
        <ReviewCard
          r={stats.review}
          cut={Math.round(stats.low_confidence_threshold * 100)}
          showType={stats.model === 'fusion'}
          onShowWrong={() => setFilter({ model: id, review: 'wrong' })}
          onShowUnreviewed={() => setFilter({ model: id, review: 'unreviewed' })}
        />
      ) : null}

      <div className="two-col model-notes">
        <section className="card">
          <h2>Suggestions</h2>
          <ol className="suggestions">
            {card.suggestions.map((s) => (
              <li key={s.title}>
                <strong>{s.title}</strong>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="card">
          <h2>Limitations</h2>
          <ul className="limits">
            {card.limitations.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </section>
      </div>

      {filter.model && <Scans tick={tick} filter={filter} onFilter={(f) => setFilter({ ...f, model: id })} />}
    </div>
  );
}

/** Top card: what the model is, its training data and how it was trained. Data from models.ts. */
function Overview({ card }: { card: ModelCard }) {
  return (
    <section className="card">
      <div className="toolbar" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{card.architecture}</h2>
        <div className="toolbar">
          <span className="pill pill-good"><span aria-hidden>●</span>In use</span>
        </div>
      </div>
      <p className="model-purpose">{card.purpose}</p>
      <dl className="kv">
        <dt>Training data</dt><dd>{card.dataset}</dd>
        <dt>How it was trained</dt>
        <dd>
          <ul className="plain-list">
            {card.training.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </dd>
      </dl>
    </section>
  );
}

/** One number box. Used for the training accuracy and the live counts. */
function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="metric">
      <div className="tile-label">{label}</div>
      <div className="tile-value num">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

// "NN% of results" text under a tile (nothing when there are no results yet).
const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}% of results` : undefined);

/** Live fracture counts from the server. */
function FractureLive({ s }: { s: FractureStats | FusionStats }) {
  const done = s.fracture_suggested + s.no_fracture;
  const cut = Math.round(s.low_confidence_threshold * 100);
  return (
    <div className="grid-tiles">
      <Tile label="Scans run" value={s.scans} sub={`${s.completed} completed · ${s.failed} failed · ${s.in_progress} in progress`} />
      <Tile label="Fracture suggested" value={s.fracture_suggested} sub={pct(s.fracture_suggested, done)} />
      <Tile label="No fracture suggested" value={s.no_fracture} sub={pct(s.no_fracture, done)} />
      <Tile label={`Below ${cut}% (review)`} value={s.lower_confidence} sub={pct(s.lower_confidence, s.fracture_suggested)?.replace('results', 'findings')} />
      <Tile label="Average confidence" value={s.mean_confidence != null ? `${Math.round(s.mean_confidence * 100)}%` : 'n/a'} sub="of fracture findings" />
    </div>
  );
}

/** Live Fusion AI numbers: the fracture counts, then the suggested fracture types. */
function FusionLive({ s }: { s: FusionStats }) {
  const types = Object.entries(s.fracture_types).sort((a, b) => b[1] - a[1]);
  const label = (t: string) => (t === 'not_typed' ? 'Not typed' : FRACTURE_TYPE_NAMES[t as keyof typeof FRACTURE_TYPE_NAMES] ?? t);
  return (
    <>
      <FractureLive s={s} />
      <h3 className="drawer-section">Fracture types suggested</h3>
      {types.length === 0 ? (
        <p className="muted">No fracture suggested by Fusion AI yet.</p>
      ) : (
        <ul className="rules">
          {types.map(([t, n]) => (
            <li key={t}>
              <span>{label(t)}</span>
              <strong className="num">{n}</strong>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Live bone age counts from the server. */
function BoneAgeLive({ s }: { s: BoneAgeStats }) {
  return (
    <div className="grid-tiles">
      <Tile label="Scans run" value={s.scans} sub={`${s.completed} completed · ${s.failed} failed · ${s.in_progress} in progress`} />
      <Tile label="With an estimate" value={s.with_estimate} />
      <Tile
        label="Average gap to real age"
        value={s.mean_abs_gap_months != null ? `${s.mean_abs_gap_months.toFixed(1)} mo` : 'n/a'}
        sub={s.mean_gap_months != null ? `on average ${s.mean_gap_months >= 0 ? 'older' : 'younger'} by ${Math.abs(s.mean_gap_months).toFixed(1)} mo` : undefined}
      />
      <Tile label="Within 12 months of real age" value={s.within_12_months} sub={pct(s.within_12_months, s.with_estimate)?.replace('results', 'estimates')} />
    </div>
  );
}

/** "X of Y right (Z%)" for a group of reviews, or a dash when there are none. */
function rightOf(correct: number, reviewed: number): string {
  return reviewed > 0 ? `${correct} of ${reviewed} right (${Math.round((correct / reviewed) * 100)}%)` : 'No reviews yet';
}

/**
 * Admin review: how often the AI was right on the scans an admin checked, the kinds of mistakes,
 * and the same by the AI's confidence. Numbers from model_stats "review" (analysis_server/admin.py).
 */
function ReviewCard({ r, cut, showType, onShowWrong, onShowUnreviewed }: {
  r: ReviewStats;
  cut: number;
  showType: boolean;
  onShowWrong: () => void;
  onShowUnreviewed: () => void;
}) {
  const wrong = r.false_alarm + r.missed + r.wrong_place;
  return (
    <section className="card">
      <div className="toolbar" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <h2 style={{ margin: 0 }}>Admin review</h2>
        <div className="toolbar">
          <button className="btn" onClick={onShowUnreviewed} disabled={r.reviewable - r.reviewed <= 0}>Review more scans</button>
          <button className="btn" onClick={onShowWrong} disabled={wrong === 0}>Show scans marked wrong</button>
        </div>
      </div>
      <p className="muted section-lead">
        Admins mark each finding right or wrong in the scan details. These numbers come only from the scans that were reviewed,
        so they say more as more scans are checked.
      </p>
      <div className="grid-tiles">
        <Tile label="Reviewed" value={r.reviewed} sub={`of ${r.reviewable} finished scans`} />
        <Tile label="AI right" value={r.agreement != null ? `${Math.round(r.agreement * 100)}%` : 'n/a'} sub={r.reviewed ? `${r.correct} of ${r.reviewed}` : 'No reviews yet'} />
        <Tile label="False alarms" value={r.false_alarm} sub="suggested a fracture, none there" />
        <Tile label="Missed fractures" value={r.missed} sub="suggested none, one was there" />
        <Tile label="Wrong place" value={r.wrong_place} sub="fracture there, boxes elsewhere" />
      </div>
      <h3 className="drawer-section">By what the AI said</h3>
      <ul className="rules model-breakdown">
        <li><span>Fracture, {cut}% and above</span><strong className="num">{rightOf(r.bands.higher.correct, r.bands.higher.reviewed)}</strong></li>
        <li><span>Fracture, below {cut}% (lower confidence)</span><strong className="num">{rightOf(r.bands.lower.correct, r.bands.lower.reviewed)}</strong></li>
        <li><span>No fracture</span><strong className="num">{rightOf(r.bands.no_fracture.correct, r.bands.no_fracture.reviewed)}</strong></li>
        {showType ? (
          <li><span>Fracture type</span><strong className="num">{rightOf(r.type_correct, r.type_checked)}</strong></li>
        ) : null}
      </ul>
    </section>
  );
}
