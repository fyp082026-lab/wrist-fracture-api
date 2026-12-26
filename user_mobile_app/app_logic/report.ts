/**
 * PDF report of one scan result: builds the report as an HTML page.
 *
 * FLOW: the result screen (app/(app)/scan/[id].tsx) -> reportExport.ts shareScanReport()
 *   -> buildReportHtml() (here) -> expo-print turns the HTML into a PDF -> share sheet.
 * Everything here is plain text work, so it is unit-tested without a phone
 * (app_logic_tests/report.test.ts). The wording matches the result screen, and every
 * finding is worded as an AI-assisted suggestion, never a diagnosis.
 */
import {
  ANALYSIS_MODE_INFO,
  BONE_AGE_RANGE_NOTE,
  DEFAULT_CLINICAL_DISCLAIMER,
  UNRELIABLE_RESULT_TEXT,
  bandEvidence,
  boneAgeRange,
  deriveFindingStatus,
  formatAgeMonths,
  fractureTypeText,
  runsBoneAge,
  runsFracture,
  xrayWarningFrom,
  type AnalysisResultRow,
} from './contract';
import { formatFullScanDate } from './format';
import type { ScanRecord } from './records';

/** What the report needs. The X-ray comes in as a data URI (data:image/jpeg;base64,...) so the
 * PDF does not depend on the short-lived image link; null prints "image not available". */
export interface ReportInput {
  record: ScanRecord;
  imageDataUri: string | null;
  generatedAt: Date;
}

/** A report can only be made for a finished scan with a saved result. Used to show the button. */
export function canMakeReport(record: Pick<ScanRecord, 'status' | 'result'> | null | undefined): boolean {
  return record?.status === 'completed' && record.result != null;
}

/** File name of the PDF, e.g. "PediaFracture_PF-0142_2026-12-23.pdf". Only letters, digits,
 * dashes and underscores are kept, so it is a safe name on every phone and computer. */
export function reportFileName(record: Pick<ScanRecord, 'created_at' | 'patient'>): string {
  const code = (record.patient?.patient_code ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const d = new Date(Date.parse(record.created_at));
  const date = Number.isNaN(d.getTime())
    ? 'scan'
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `PediaFracture_${code || 'scan'}_${date}.pdf`;
}

/** Makes text safe to put inside the HTML (patient codes and server text are not trusted markup). */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type Tone = 'fracture' | 'intact' | 'low' | 'neutral';

/** The finding headline and its colour, same wording as the app's finding chip (ui.tsx findingLook). */
export function reportFinding(result: Pick<AnalysisResultRow, 'fracture_detected' | 'confidence'>): { label: string; tone: Tone } {
  if (result.fracture_detected === null) return { label: 'Fracture check not run', tone: 'neutral' };
  const s = deriveFindingStatus(result.fracture_detected, result.confidence);
  if (s === 'no_fracture') return { label: 'No fracture suggested', tone: 'intact' };
  if (s === 'low_confidence') return { label: 'Lower confidence, review carefully', tone: 'low' };
  return { label: 'Fracture suggested', tone: 'fracture' };
}

const genderText = (g: 'M' | 'F' | undefined | null) => (g === 'F' ? 'Female' : g === 'M' ? 'Male' : 'Unknown');

/** One "label  value" line. Both parts are escaped here. */
function row(label: string, value: string): string {
  return `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
}

/** The X-ray with its fracture boxes drawn on top, as on the result screen. */
function xraySection(input: ReportInput): string {
  const r = input.record.result;
  if (!input.imageDataUri || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(input.imageDataUri)) {
    return '<div class="xray empty">X-ray image not available</div>';
  }
  const boxes = (r && runsFracture(r.analysis_mode) && !xrayWarningFrom(r.clinical_disclaimer) ? r.detections : [])
    .map((d) => {
      const [x1, y1, x2, y2] = d.box_normalized.map((v) => Math.min(1, Math.max(0, Number(v)) || 0));
      const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
      return (
        `<div class="box" style="left:${pct(x1)};top:${pct(y1)};width:${pct(x2 - x1)};height:${pct(y2 - y1)}">` +
        `<span>${Math.round(d.confidence * 100)}%</span></div>`
      );
    })
    .join('');
  return `<div class="xray"><div class="frame"><img src="${input.imageDataUri}" alt="Wrist X-ray" />${boxes}</div></div>`;
}

/** Fracture detection card. */
function fractureSection(r: AnalysisResultRow): string {
  const head = `<h2>Fracture detection · ${escapeHtml(ANALYSIS_MODE_INFO.fracture.model)}</h2>`;
  if (!runsFracture(r.analysis_mode)) return `<section>${head}<p class="muted">Not run for this scan.</p></section>`;
  const warning = xrayWarningFrom(r.clinical_disclaimer);
  if (warning) {
    return `<section>${head}<p class="headline tone-low">Check this image</p><p>${escapeHtml(warning)}</p><p>${escapeHtml(UNRELIABLE_RESULT_TEXT)}</p></section>`;
  }
  const f = reportFinding(r);
  const regions = r.fracture_detected
    ? `The model suggests ${r.detections.length} possible fracture region${r.detections.length === 1 ? '' : 's'}, highlighted on the image.`
    : 'The model did not suggest a fracture on this image.';
  const conf = `Top confidence ${r.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'not available'}`;
  const evidence = bandEvidence(r.fracture_detected, r.confidence);
  const type = fractureTypeText(r.fracture_type, r.fracture_detected);
  return (
    `<section>${head}<p class="headline tone-${f.tone}">${escapeHtml(f.label)}</p>` +
    `<p>${escapeHtml(regions)}</p><p class="strong">${escapeHtml(conf)}</p>` +
    (evidence ? `<p class="small">${escapeHtml(evidence)}</p>` : '') +
    (type ? `<p class="small strong">${escapeHtml(type)}</p>` : '') +
    '</section>'
  );
}

/** Bone age card. */
function boneAgeSection(record: ScanRecord, r: AnalysisResultRow): string {
  const head = `<h2>Bone age · ${escapeHtml(ANALYSIS_MODE_INFO.bone_age.model)}</h2>`;
  if (!runsBoneAge(r.analysis_mode)) return `<section>${head}<p class="muted">Not run for this scan.</p></section>`;
  if (xrayWarningFrom(r.clinical_disclaimer)) return `<section>${head}<p>${escapeHtml(UNRELIABLE_RESULT_TEXT)}</p></section>`;
  const p = record.patient;
  const est = r.bone_age_months;
  const rows = [
    row('Estimated bone age', est != null ? formatAgeMonths(est) : 'Not available'),
    row('Actual age', p ? formatAgeMonths(p.age_months) : 'Unknown'),
  ];
  if (est != null) {
    const range = boneAgeRange(est);
    rows.push(row('Likely range', `${formatAgeMonths(range.low)} to ${formatAgeMonths(range.high)}`));
    if (p) {
      const diff = Math.round(est - p.age_months);
      rows.push(row('Bone age vs. actual age', diff === 0 ? 'Same' : `${diff > 0 ? '+' : '−'}${formatAgeMonths(Math.abs(diff))}`));
    }
  }
  return `<section>${head}<table>${rows.join('')}</table>${est != null ? `<p class="small muted">${escapeHtml(BONE_AGE_RANGE_NOTE)}</p>` : ''}</section>`;
}

// Print colours: the app's brand blue with darker status colours that read on white paper.
const CSS = `
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Inter, -apple-system, Roboto, 'Segoe UI', Arial, sans-serif; color: #1B1F25; font-size: 11.5px; line-height: 1.5; }
header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #0272EA; padding-bottom: 10px; margin-bottom: 14px; }
header h1 { margin: 0; font-size: 20px; letter-spacing: -0.2px; }
header .brand { color: #0272EA; font-weight: 700; font-size: 12px; letter-spacing: 0.4px; text-transform: uppercase; }
header .when { color: #595452; font-size: 10.5px; text-align: right; }
.grid { display: flex; gap: 14px; align-items: flex-start; }
.col { flex: 1; min-width: 0; }
section { border: 1px solid #D5CDC8; border-radius: 12px; padding: 10px 14px; margin-bottom: 10px; page-break-inside: avoid; }
h2 { margin: 0 0 6px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; color: #595452; }
p { margin: 4px 0; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-weight: 400; color: #595452; padding: 3px 8px 3px 0; width: 48%; }
td { font-weight: 600; padding: 3px 0; font-variant-numeric: tabular-nums; }
.headline { font-size: 17px; font-weight: 700; margin: 2px 0 6px; }
.tone-fracture { color: #C62828; } .tone-intact { color: #1B7F55; } .tone-low { color: #9A6200; } .tone-neutral { color: #595452; }
.strong { font-weight: 700; } .small { font-size: 10px; } .muted { color: #595452; }
.xray { background: #010C1A; border-radius: 12px; padding: 8px; text-align: center; page-break-inside: avoid; }
.xray.empty { color: #A9A29D; padding: 60px 8px; }
.frame { position: relative; display: inline-block; max-width: 100%; }
.frame img { display: block; max-width: 100%; max-height: 118mm; }
.box { position: absolute; border: 2px solid #FF8A80; border-radius: 4px; background: rgba(255, 138, 128, 0.12); }
.box span { position: absolute; top: -16px; left: -2px; background: #FF8A80; color: #010C1A; font-size: 9px; font-weight: 700; padding: 0 4px; border-radius: 3px; }
.disclaimer { border: 1px solid #E0A93B; background: #FFF6E5; color: #6B4A00; border-radius: 12px; padding: 8px 12px; font-weight: 600; margin-top: 4px; }
footer { margin-top: 10px; color: #595452; font-size: 9.5px; text-align: center; }
`;

/**
 * Builds the whole report as one HTML page (A4). Input: the scan record as the result
 * screen has it, the X-ray as a data URI, and the time the report is made.
 * Result goes to: reportExport.ts, which prints it to a PDF file.
 */
export function buildReportHtml(input: ReportInput): string {
  const { record } = input;
  const r = record.result;
  const p = record.patient;
  const scanDate = formatFullScanDate(Date.parse(record.created_at));
  const made = formatFullScanDate(input.generatedAt.getTime());
  const mode = r?.analysis_mode ?? record.mode;

  const details = [
    row('Patient code', p?.patient_code || 'None'),
    row('Age', p ? formatAgeMonths(p.age_months) : 'Unknown'),
    row('Gender', genderText(p?.gender)),
    row('Scan date', scanDate),
    row('Analysis', ANALYSIS_MODE_INFO[mode].title),
  ].join('');

  const results = r
    ? fractureSection(r) + boneAgeSection(record, r)
    : '<section><h2>Result</h2><p class="muted">No saved result for this scan.</p></section>';

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(reportFileName(record).replace(/\.pdf$/, ''))}</title>
<style>${CSS}</style></head>
<body>
<header>
  <div><div class="brand">PediaFracture AI</div><h1>Wrist X-ray scan report</h1></div>
  <div class="when">Report made ${escapeHtml(made)}</div>
</header>
<div class="grid">
  <div class="col">${xraySection(input)}</div>
  <div class="col">
    <section><h2>Patient and scan</h2><table>${details}</table></section>
    ${results}
  </div>
</div>
<div class="disclaimer">${escapeHtml(r?.clinical_disclaimer || DEFAULT_CLINICAL_DISCLAIMER)}</div>
<footer>Made with the PediaFracture AI app.</footer>
</body></html>`;
}
