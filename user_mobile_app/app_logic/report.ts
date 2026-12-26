/**
 * PDF report of one scan result, drawn directly as a PDF file.
 *
 * FLOW: the result screen (app/(app)/scan/[id].tsx) -> reportExport.ts shareScanReport()
 *   -> buildReportContent() picks the text (same wording as the result screen)
 *   -> renderReportPdf() draws it with pdf-lib -> reportExport.ts saves and shares the bytes.
 *
 * The PDF is drawn in JavaScript rather than printed from a hidden web page, because
 * Android's web-page printing produced empty files on phones (Dec 26 test). The same code
 * runs in the unit tests (app_logic_tests/report.test.ts), so the file a phone makes is the
 * file the tests check. Every finding is worded as an AI-assisted suggestion, never a diagnosis.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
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
  type BoxNormalized,
} from './contract';
import { formatFullScanDate } from './format';
import type { ScanRecord } from './records';

// ─── What the report says ────────────────────────────────────────────────────

export type Tone = 'fracture' | 'intact' | 'low' | 'neutral';
export type LineStyle = 'body' | 'strong' | 'small' | 'smallStrong' | 'muted';

export interface ReportRow { label: string; value: string }
export interface ReportSection {
  title: string;
  headline?: { text: string; tone: Tone };
  lines: { text: string; style: LineStyle }[];
  rows: ReportRow[];
  note?: string;
}
/** Everything printed on the report, in reading order. Built by buildReportContent(). */
export interface ReportContent {
  title: string;
  made: string;
  details: ReportRow[];
  sections: ReportSection[];
  /** Fracture boxes drawn on the X-ray (none when the model output is hidden). */
  boxes: { box: BoxNormalized; label: string }[];
  disclaimer: string;
  footer: string;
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

/** The finding headline and its colour, same wording as the app's finding chip (ui.tsx findingLook). */
export function reportFinding(result: Pick<AnalysisResultRow, 'fracture_detected' | 'confidence'>): { text: string; tone: Tone } {
  if (result.fracture_detected === null) return { text: 'Fracture check not run', tone: 'neutral' };
  const s = deriveFindingStatus(result.fracture_detected, result.confidence);
  if (s === 'no_fracture') return { text: 'No fracture suggested', tone: 'intact' };
  if (s === 'low_confidence') return { text: 'Lower confidence, review carefully', tone: 'low' };
  return { text: 'Fracture suggested', tone: 'fracture' };
}

const genderText = (g: 'M' | 'F' | undefined | null) => (g === 'F' ? 'Female' : g === 'M' ? 'Male' : 'Unknown');
const NOT_RUN = 'Not run for this scan.';

function fractureSection(r: AnalysisResultRow): ReportSection {
  const s: ReportSection = { title: `Fracture detection · ${ANALYSIS_MODE_INFO.fracture.model}`, lines: [], rows: [] };
  if (!runsFracture(r.analysis_mode)) {
    s.lines.push({ text: NOT_RUN, style: 'muted' });
    return s;
  }
  const warning = xrayWarningFrom(r.clinical_disclaimer);
  if (warning) {
    s.headline = { text: 'Check this image', tone: 'low' };
    s.lines.push({ text: warning, style: 'body' }, { text: UNRELIABLE_RESULT_TEXT, style: 'body' });
    return s;
  }
  s.headline = reportFinding(r);
  s.lines.push({
    text: r.fracture_detected
      ? `The model suggests ${r.detections.length} possible fracture region${r.detections.length === 1 ? '' : 's'}, highlighted on the image.`
      : 'The model did not suggest a fracture on this image.',
    style: 'body',
  });
  s.lines.push({ text: `Top confidence ${r.confidence != null ? `${Math.round(r.confidence * 100)}%` : 'not available'}`, style: 'strong' });
  const evidence = bandEvidence(r.fracture_detected, r.confidence);
  if (evidence) s.lines.push({ text: evidence, style: 'small' });
  const type = fractureTypeText(r.fracture_type, r.fracture_detected);
  if (type) s.lines.push({ text: type, style: 'smallStrong' });
  return s;
}

function boneAgeSection(record: ScanRecord, r: AnalysisResultRow): ReportSection {
  const s: ReportSection = { title: `Bone age · ${ANALYSIS_MODE_INFO.bone_age.model}`, lines: [], rows: [] };
  if (!runsBoneAge(r.analysis_mode)) {
    s.lines.push({ text: NOT_RUN, style: 'muted' });
    return s;
  }
  if (xrayWarningFrom(r.clinical_disclaimer)) {
    s.lines.push({ text: UNRELIABLE_RESULT_TEXT, style: 'body' });
    return s;
  }
  const p = record.patient;
  const est = r.bone_age_months;
  s.rows.push({ label: 'Estimated bone age', value: est != null ? formatAgeMonths(est) : 'Not available' });
  s.rows.push({ label: 'Actual age', value: p ? formatAgeMonths(p.age_months) : 'Unknown' });
  if (est != null) {
    const range = boneAgeRange(est);
    s.rows.push({ label: 'Likely range', value: `${formatAgeMonths(range.low)} to ${formatAgeMonths(range.high)}` });
    if (p) {
      const diff = Math.round(est - p.age_months);
      s.rows.push({ label: 'Bone age vs. actual age', value: diff === 0 ? 'Same' : `${diff > 0 ? '+' : '-'}${formatAgeMonths(Math.abs(diff))}` });
    }
    s.note = BONE_AGE_RANGE_NOTE;
  }
  return s;
}

/**
 * Picks every text on the report from the scan record, as the result screen shows it.
 * Result goes to: renderReportPdf().
 */
export function buildReportContent(record: ScanRecord, generatedAt: Date): ReportContent {
  const r = record.result;
  const p = record.patient;
  const mode = r?.analysis_mode ?? record.mode;
  const showBoxes = r != null && runsFracture(r.analysis_mode) && xrayWarningFrom(r.clinical_disclaimer) == null;
  return {
    title: 'Wrist X-ray scan report',
    made: `Report made ${formatFullScanDate(generatedAt.getTime())}`,
    details: [
      { label: 'Patient code', value: p?.patient_code || 'None' },
      { label: 'Age', value: p ? formatAgeMonths(p.age_months) : 'Unknown' },
      { label: 'Gender', value: genderText(p?.gender) },
      { label: 'Scan date', value: formatFullScanDate(Date.parse(record.created_at)) },
      { label: 'Analysis', value: ANALYSIS_MODE_INFO[mode].title },
    ],
    sections: r
      ? [fractureSection(r), boneAgeSection(record, r)]
      : [{ title: 'Result', lines: [{ text: 'No saved result for this scan.', style: 'muted' }], rows: [] }],
    boxes: showBoxes ? r.detections.map((d) => ({ box: d.box_normalized, label: `${Math.round(d.confidence * 100)}%` })) : [],
    disclaimer: r?.clinical_disclaimer || DEFAULT_CLINICAL_DISCLAIMER,
    footer: 'Made with the PediaFracture AI app.',
  };
}

// ─── Drawing the PDF ─────────────────────────────────────────────────────────

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
// The app's brand blue, with darker status colours that read on white paper.
const C = {
  ink: hex('#1B1F25'),
  muted: hex('#595452'),
  line: hex('#D5CDC8'),
  blue: hex('#0272EA'),
  well: hex('#010C1A'),
  wellText: hex('#A9A29D'),
  box: hex('#FF8A80'),
  amberLine: hex('#E0A93B'),
  amberBg: hex('#FFF6E5'),
  amberText: hex('#6B4A00'),
  tone: { fracture: hex('#C62828'), intact: hex('#1B7F55'), low: hex('#9A6200'), neutral: hex('#595452') } as Record<Tone, RGB>,
};

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 40;
const GAP = 16;
const LEFT_W = 238;
const RIGHT_X = MARGIN + LEFT_W + GAP;
const RIGHT_W = A4.width - MARGIN - RIGHT_X;
const PAD = 12;

/** The standard PDF fonts only print Latin text. Swaps the few common characters they lack
 * and replaces anything else (e.g. a patient code typed in another script) with "?". */
export function printable(font: PDFFont, text: string): string {
  const swapped = text
    .replace(/[\u2212\u2010\u2011]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ');
  let out = '';
  for (const ch of swapped) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += '?';
    }
  }
  return out;
}

/** Splits text into lines that fit `width` at `size`. A word wider than the column is cut. */
export function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const words = printable(font, text).split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
    while (line.length > 1 && font.widthOfTextAtSize(line, size) > width) {
      let cut = line.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** A rounded rectangle whose top-left corner is (x, top), in page coordinates. */
function roundRect(page: PDFPage, x: number, top: number, w: number, h: number, r: number, opts: { fill?: RGB; border?: RGB }) {
  const path = `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
  page.drawSvgPath(path, { x, y: top, color: opts.fill, borderColor: opts.border, borderWidth: opts.border ? 0.8 : 0 });
}

interface Fonts { regular: PDFFont; bold: PDFFont }

const STYLE: Record<LineStyle, { size: number; bold: boolean; color: RGB; leading: number }> = {
  body: { size: 9.5, bold: false, color: C.ink, leading: 13 },
  strong: { size: 9.5, bold: true, color: C.ink, leading: 13 },
  small: { size: 8, bold: false, color: C.ink, leading: 11 },
  smallStrong: { size: 8, bold: true, color: C.ink, leading: 11 },
  muted: { size: 9.5, bold: false, color: C.muted, leading: 13 },
};

/** Draws label/value rows from `top` down. Returns the height used. */
function drawRows(page: PDFPage, f: Fonts, rows: ReportRow[], x: number, top: number, width: number): number {
  const labelW = width * 0.46;
  let y = top;
  for (const row of rows) {
    const label = wrap(f.regular, row.label, 9, labelW - 6);
    const value = wrap(f.bold, row.value, 9, width - labelW);
    label.forEach((t, i) => page.drawText(t, { x, y: y - 9 - i * 12, size: 9, font: f.regular, color: C.muted }));
    value.forEach((t, i) => page.drawText(t, { x: x + labelW, y: y - 9 - i * 12, size: 9, font: f.bold, color: C.ink }));
    y -= Math.max(label.length, value.length) * 12 + 4;
  }
  return top - y;
}

/** Draws one bordered section card with its top at `top`. Returns its height. */
function drawSection(page: PDFPage, f: Fonts, s: ReportSection, x: number, top: number, width: number): number {
  const inner = width - PAD * 2;
  let y = top - PAD;
  page.drawText(printable(f.bold, s.title.toUpperCase()), { x: x + PAD, y: y - 7.5, size: 7.5, font: f.bold, color: C.muted });
  y -= 7.5 + 7;
  if (s.headline) {
    for (const t of wrap(f.bold, s.headline.text, 14, inner)) {
      page.drawText(t, { x: x + PAD, y: y - 14, size: 14, font: f.bold, color: C.tone[s.headline.tone] });
      y -= 18;
    }
    y -= 2;
  }
  for (const line of s.lines) {
    const st = STYLE[line.style];
    const font = st.bold ? f.bold : f.regular;
    for (const t of wrap(font, line.text, st.size, inner)) {
      page.drawText(t, { x: x + PAD, y: y - st.size, size: st.size, font, color: st.color });
      y -= st.leading;
    }
    y -= 3;
  }
  if (s.rows.length) y -= drawRows(page, f, s.rows, x + PAD, y, inner);
  if (s.note) {
    y -= 2;
    for (const t of wrap(f.regular, s.note, 7.5, inner)) {
      page.drawText(t, { x: x + PAD, y: y - 7.5, size: 7.5, font: f.regular, color: C.muted });
      y -= 10;
    }
  }
  const height = top - y + PAD - 3;
  roundRect(page, x, top, width, height, 9, { border: C.line });
  return height;
}

/** The X-ray panel with its fracture boxes, top at `top`. Returns the panel height. */
function drawXray(page: PDFPage, f: Fonts, image: PDFImage | null, boxes: ReportContent['boxes'], top: number): number {
  if (!image) {
    const h = 170;
    roundRect(page, MARGIN, top, LEFT_W, h, 10, { fill: C.well });
    const t = 'X-ray image not available';
    page.drawText(t, { x: MARGIN + (LEFT_W - f.regular.widthOfTextAtSize(t, 9)) / 2, y: top - h / 2 - 3, size: 9, font: f.regular, color: C.wellText });
    return h;
  }
  const scale = Math.min((LEFT_W - 16) / image.width, 380 / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  const panelH = h + 16;
  roundRect(page, MARGIN, top, LEFT_W, panelH, 10, { fill: C.well });
  const ix = MARGIN + (LEFT_W - w) / 2;
  const iy = top - 8 - h; // bottom-left corner of the image
  page.drawImage(image, { x: ix, y: iy, width: w, height: h });
  for (const b of boxes) {
    const [x1, y1, x2, y2] = b.box.map((v) => Math.min(1, Math.max(0, Number(v) || 0)));
    const bx = ix + x1 * w;
    const by = iy + (1 - y2) * h;
    const bw = Math.max(1, (x2 - x1) * w);
    const bh = Math.max(1, (y2 - y1) * h);
    page.drawRectangle({ x: bx, y: by, width: bw, height: bh, color: C.box, opacity: 0.14, borderColor: C.box, borderWidth: 1.6, borderOpacity: 1 });
    const label = printable(f.bold, b.label);
    const lw = f.bold.widthOfTextAtSize(label, 7) + 6;
    const ly = Math.min(by + bh + 1, top - 8 - 10);
    page.drawRectangle({ x: bx, y: ly, width: lw, height: 10, color: C.box });
    page.drawText(label, { x: bx + 3, y: ly + 2.5, size: 7, font: f.bold, color: C.well });
  }
  return panelH;
}

/**
 * Draws the report as a one-page A4 PDF. Input: the report text and the X-ray as JPEG bytes
 * (null, or bytes that are not a JPEG, print "image not available").
 * Result goes to: reportExport.ts, which saves and shares the bytes.
 */
export async function renderReportPdf(content: ReportContent, xrayJpeg: Uint8Array | null): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(content.title);
  doc.setProducer('PediaFracture AI');
  doc.setCreator('PediaFracture AI');
  const f: Fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const page = doc.addPage([A4.width, A4.height]);

  let image: PDFImage | null = null;
  if (xrayJpeg && xrayJpeg.length > 0) {
    try {
      image = await doc.embedJpg(xrayJpeg);
    } catch {
      image = null;
    }
  }

  // Header: brand, title, time made, blue rule.
  let top = A4.height - MARGIN;
  page.drawText('PEDIAFRACTURE AI', { x: MARGIN, y: top - 9, size: 9, font: f.bold, color: C.blue });
  page.drawText(printable(f.bold, content.title), { x: MARGIN, y: top - 32, size: 19, font: f.bold, color: C.ink });
  const made = printable(f.regular, content.made);
  page.drawText(made, { x: A4.width - MARGIN - f.regular.widthOfTextAtSize(made, 8.5), y: top - 31, size: 8.5, font: f.regular, color: C.muted });
  top -= 42;
  page.drawRectangle({ x: MARGIN, y: top - 2.5, width: A4.width - MARGIN * 2, height: 2.5, color: C.blue });
  top -= 16;

  // Left column: the X-ray. Right column: patient details, then the result cards.
  const leftBottom = top - drawXray(page, f, image, content.boxes, top);
  let right = top;
  right -= drawSection(page, f, { title: 'Patient and scan', rows: content.details, lines: [] }, RIGHT_X, right, RIGHT_W) + 10;
  for (const s of content.sections) right -= drawSection(page, f, s, RIGHT_X, right, RIGHT_W) + 10;

  // Disclaimer across the page, then the footer.
  let y = Math.min(leftBottom - 12, right - 2);
  const disc = wrap(f.bold, content.disclaimer, 9, A4.width - MARGIN * 2 - 24);
  const dh = disc.length * 12 + 14;
  roundRect(page, MARGIN, y, A4.width - MARGIN * 2, dh, 9, { fill: C.amberBg, border: C.amberLine });
  disc.forEach((t, i) => page.drawText(t, { x: MARGIN + 12, y: y - 16 - i * 12, size: 9, font: f.bold, color: C.amberText }));
  y -= dh + 14;
  const foot = printable(f.regular, content.footer);
  page.drawText(foot, { x: (A4.width - f.regular.widthOfTextAtSize(foot, 8)) / 2, y: y - 8, size: 8, font: f.regular, color: C.muted });

  return doc.save();
}

/** Builds the report of a scan and returns the PDF file's bytes. Used by reportExport.ts. */
export async function buildReportPdf(record: ScanRecord, xrayJpeg: Uint8Array | null, generatedAt = new Date()): Promise<Uint8Array> {
  return renderReportPdf(buildReportContent(record, generatedAt), xrayJpeg);
}
