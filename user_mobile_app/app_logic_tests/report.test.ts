// Unit tests for app_logic/report.ts: the text of the PDF report and the PDF file itself.
// The PDF is drawn by the same code the phone runs, so these tests check the real file.
// Run with `npm test`; nothing here touches the network, the phone or the database.
import { describe, expect, it } from '@jest/globals';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { buildReportContent, buildReportPdf, canMakeReport, printable, reportFileName, reportFinding, wrap, type ReportContent } from '@/app_logic/report';
import { BONE_AGE_RANGE_NOTE, DEFAULT_CLINICAL_DISCLAIMER, UNRELIABLE_RESULT_TEXT } from '@/app_logic/contract';
import type { ScanRecord } from '@/app_logic/records';

// A real 40 x 60 JPEG (dark with a bright bar), so the image path of the PDF is exercised.
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAA8ACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyGtzw14S1DxT9p+wzW0f2bZv89mGd2cYwD/dNYdemfB3/AJjH/bD/ANqUAZn/AAqTX/8An807/v5J/wDEVk+IvA2p+GdPS9vZ7SSOSURAQuxOSCe6jj5TXutcN8W/+RWtv+v5P/QHoA8gooooAK9M+Dv/ADGP+2H/ALUrzOvTPg7/AMxj/th/7UoA9Mrhvi3/AMitbf8AX8n/AKA9dzXDfFv/AJFa2/6/k/8AQHoA8gooooAK9M+Dv/MY/wC2H/tSvM69M+Dv/MY/7Yf+1KAPTK4b4t/8itbf9fyf+gPXc1w3xb/5Fa2/6/k/9AegDyCiiigAr0z4O/8AMY/7Yf8AtSvM6KAPpiuG+Lf/ACK1t/1/J/6A9eQUUAFFFFAH/9k='), (c) => c.charCodeAt(0));
const WHEN = new Date('2026-12-26T10:00:00Z');

function makeRecord(over: Partial<ScanRecord> = {}, result: Partial<NonNullable<ScanRecord['result']>> = {}): ScanRecord {
  return {
    id: 's1',
    mode: 'both',
    status: 'completed',
    created_at: '2026-12-23T09:20:00Z',
    image_path: 'u1/s1.jpg',
    patient: { id: 'p1', patient_code: 'PF-0142', age_months: 100, gender: 'M' },
    resultUnreadable: false,
    imageUrl: 'https://example.com/x.jpg',
    result: {
      scan_id: 's1',
      analysis_mode: 'both',
      fracture_detected: true,
      fracture_type: null,
      confidence: 0.91,
      detections: [{ label: 'Fracture', confidence: 0.91, box_normalized: [0.4, 0.5, 0.6, 0.7] }],
      bone_age_months: 108,
      grad_cam_path: null,
      clinical_disclaimer: 'AI-assisted finding. Decision support only, not a diagnosis.',
      created_at: '2026-12-23T09:21:00Z',
      ...result,
    },
    ...over,
  };
}

/** Every text on the report, joined, for simple "does it say ..." checks. */
function allText(c: ReportContent): string {
  return [
    c.title, c.made, c.disclaimer, c.footer,
    ...c.details.flatMap((r) => [r.label, r.value]),
    ...c.sections.flatMap((s) => [s.title, s.headline?.text ?? '', ...s.lines.map((l) => l.text), ...s.rows.flatMap((r) => [r.label, r.value]), s.note ?? '']),
  ].join('\n');
}
const content = (r: ScanRecord) => buildReportContent(r, WHEN);

describe('canMakeReport', () => {
  it('only allows a finished scan with a saved result', () => {
    expect(canMakeReport(makeRecord())).toBe(true);
    expect(canMakeReport(makeRecord({ status: 'analyzing' }))).toBe(false);
    expect(canMakeReport(makeRecord({ status: 'failed' }))).toBe(false);
    expect(canMakeReport(makeRecord({ result: null }))).toBe(false);
    expect(canMakeReport(null)).toBe(false);
  });
});

describe('reportFileName', () => {
  it('uses the patient code and the scan date', () => {
    expect(reportFileName(makeRecord())).toMatch(/^PediaFracture_PF-0142_2026-12-2[34]\.pdf$/);
  });
  it('keeps only safe characters and falls back to "scan"', () => {
    const odd = makeRecord({ patient: { id: 'p', patient_code: ' a/b\\c:*?<>|"  ', age_months: 5, gender: 'F' } });
    expect(reportFileName(odd)).toMatch(/^PediaFracture_a-b-c_\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(reportFileName(makeRecord({ patient: null }))).toMatch(/^PediaFracture_scan_/);
    expect(reportFileName(makeRecord({ created_at: 'not a date' }))).toBe('PediaFracture_PF-0142_scan.pdf');
  });
});

describe('reportFinding', () => {
  it('uses the same three wordings as the app', () => {
    expect(reportFinding({ fracture_detected: true, confidence: 0.9 }).text).toBe('Fracture suggested');
    expect(reportFinding({ fracture_detected: true, confidence: 0.4 }).text).toBe('Lower confidence, review carefully');
    expect(reportFinding({ fracture_detected: false, confidence: 0.1 }).text).toBe('No fracture suggested');
    expect(reportFinding({ fracture_detected: null, confidence: null }).text).toBe('Fracture check not run');
  });
});

describe('buildReportContent', () => {
  it('holds the patient, the fracture finding, the bone age and the disclaimer', () => {
    const text = allText(content(makeRecord()));
    for (const s of ['PF-0142', '8y 4m', 'Male', 'Fracture suggested', 'Top confidence 91%', '9y 0m', '+0y 8m', BONE_AGE_RANGE_NOTE, 'Decision support only, not a diagnosis.']) {
      expect(text).toContain(s);
    }
    expect(text).not.toMatch(/diagnosed|confirmed fracture|clinician|doctor/i);
    expect(content(makeRecord()).boxes).toEqual([{ box: [0.4, 0.5, 0.6, 0.7], label: '91%' }]);
  });

  it('shows "not run" for a model the scan did not use', () => {
    const fractureOnly = content(makeRecord({ mode: 'fracture' }, { analysis_mode: 'fracture', bone_age_months: null }));
    expect(fractureOnly.sections[1].lines[0].text).toBe('Not run for this scan.');
    const boneOnly = content(makeRecord({ mode: 'bone_age' }, { analysis_mode: 'bone_age', fracture_detected: null, confidence: null, detections: [] }));
    expect(boneOnly.sections[0].lines[0].text).toBe('Not run for this scan.');
    expect(boneOnly.boxes).toEqual([]);
  });

  it('hides every model output when the image may not be a wrist X-ray', () => {
    const warning = 'Warning: this image may not be a wrist X-ray (the image is in colour). Check the image before relying on this result.';
    const c = content(makeRecord({}, { clinical_disclaimer: `AI-assisted finding. ${warning}` }));
    const text = allText(c);
    expect(text).toContain('Check this image');
    expect(text).toContain(UNRELIABLE_RESULT_TEXT);
    expect(text).not.toContain('Top confidence');
    expect(text).not.toContain('9y 0m');
    expect(c.boxes).toEqual([]);
  });

  it('labels the Fusion AI fracture type as an estimate', () => {
    expect(allText(content(makeRecord({ mode: 'fusion' }, { analysis_mode: 'fusion', fracture_type: 'metaphyseal' })))).toContain('Fracture type (AI estimate): Metaphyseal');
  });

  it('falls back to the default disclaimer', () => {
    expect(content(makeRecord({}, { clinical_disclaimer: null })).disclaimer).toBe(DEFAULT_CLINICAL_DISCLAIMER);
  });
});

describe('printable and wrap', () => {
  it('keeps Latin text, swaps a minus sign and replaces other scripts', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    expect(printable(font, 'Bone age · 9y 0m − ok')).toBe('Bone age · 9y 0m - ok');
    expect(printable(font, 'مریض 7')).toBe('???? 7');
  });
  it('fits every line in the width, cutting a very long word', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    const lines = wrap(font, 'short words then ' + 'X'.repeat(80), 9, 100);
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) expect(font.widthOfTextAtSize(l, 9)).toBeLessThanOrEqual(100);
  });
});

describe('buildReportPdf', () => {
  it('makes a real one-page A4 PDF with the X-ray in it', async () => {
    const bytes = await buildReportPdf(makeRecord({ mode: 'fusion' }, { analysis_mode: 'fusion', fracture_type: 'metaphyseal' }), JPEG, WHEN);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(2000);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
    expect(doc.getTitle()).toBe('Wrist X-ray scan report');
    // The JPEG is stored in the file as an image.
    expect(Buffer.from(bytes).includes(Buffer.from('/DCTDecode'))).toBe(true);
  });

  it('still makes the PDF without an image, or with bytes that are not a JPEG', async () => {
    for (const img of [null, new Uint8Array([1, 2, 3])]) {
      const bytes = await buildReportPdf(makeRecord(), img, WHEN);
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
      expect(Buffer.from(bytes).includes(Buffer.from('/DCTDecode'))).toBe(false);
    }
  });

  it('handles long and unusual patient codes and every result kind', async () => {
    const warning = 'Warning: this image may not be a wrist X-ray (the image is in colour). Check the image before relying on this result.';
    const cases = [
      makeRecord({ patient: { id: 'p', patient_code: 'مریض-' + 'A'.repeat(60), age_months: 3, gender: 'F' } }),
      makeRecord({ mode: 'bone_age' }, { analysis_mode: 'bone_age', fracture_detected: null, confidence: null, detections: [] }),
      makeRecord({}, { fracture_detected: false, confidence: 0.1, detections: [] }),
      makeRecord({}, { confidence: 0.4 }),
      makeRecord({}, { clinical_disclaimer: `AI-assisted finding. ${warning}` }),
      makeRecord({ patient: null }),
    ];
    for (const r of cases) {
      const bytes = await buildReportPdf(r, JPEG, WHEN);
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    }
  });
});
