// Unit tests for app_logic/report.ts: the HTML that becomes the PDF report of a scan.
// Run with `npm test`; nothing here touches the network, the printer or the database.
import { describe, expect, it } from '@jest/globals';
import { buildReportHtml, canMakeReport, escapeHtml, reportFileName, reportFinding } from '@/app_logic/report';
import { BONE_AGE_RANGE_NOTE, DEFAULT_CLINICAL_DISCLAIMER, UNRELIABLE_RESULT_TEXT } from '@/app_logic/contract';
import type { ScanRecord } from '@/app_logic/records';

const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';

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

const html = (r: ScanRecord, img: string | null = IMG) =>
  buildReportHtml({ record: r, imageDataUri: img, generatedAt: new Date('2026-12-26T10:00:00Z') });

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

describe('escapeHtml', () => {
  it('escapes markup characters', () => {
    expect(escapeHtml(`<b onload="x">'&`)).toBe('&lt;b onload=&quot;x&quot;&gt;&#39;&amp;');
  });
});

describe('reportFinding', () => {
  it('uses the same three wordings as the app', () => {
    expect(reportFinding({ fracture_detected: true, confidence: 0.9 }).label).toBe('Fracture suggested');
    expect(reportFinding({ fracture_detected: true, confidence: 0.4 }).label).toBe('Lower confidence, review carefully');
    expect(reportFinding({ fracture_detected: false, confidence: 0.1 }).label).toBe('No fracture suggested');
    expect(reportFinding({ fracture_detected: null, confidence: null }).label).toBe('Fracture check not run');
  });
});

describe('buildReportHtml', () => {
  it('holds the patient, the fracture finding, the bone age and the disclaimer', () => {
    const out = html(makeRecord());
    expect(out).toContain('PF-0142');
    expect(out).toContain('8y 4m'); // actual age
    expect(out).toContain('Male');
    expect(out).toContain('Fracture suggested');
    expect(out).toContain('Top confidence 91%');
    expect(out).toContain('9y 0m'); // bone age
    expect(out).toContain('+0y 8m'); // bone age vs actual
    expect(out).toContain(BONE_AGE_RANGE_NOTE);
    expect(out).toContain('Decision support only, not a diagnosis.');
    expect(out).not.toMatch(/diagnosed|confirmed fracture|clinician|doctor/i);
  });

  it('draws one box per detection on the X-ray', () => {
    const out = html(makeRecord());
    expect(out).toContain(`src="${IMG}"`);
    expect(out.match(/class="box"/g)).toHaveLength(1);
    expect(out).toContain('left:40.00%;top:50.00%;width:20.00%;height:20.00%');
  });

  it('says when the image is missing or not a safe data URI', () => {
    expect(html(makeRecord(), null)).toContain('X-ray image not available');
    expect(html(makeRecord(), 'https://example.com/x.jpg')).toContain('X-ray image not available');
    expect(html(makeRecord(), 'data:image/jpeg;base64,abc" onerror="x')).toContain('X-ray image not available');
  });

  it('escapes the patient code and server text', () => {
    const r = makeRecord({ patient: { id: 'p', patient_code: '<script>x</script>', age_months: 60, gender: 'F' } });
    const out = html(r);
    expect(out).not.toContain('<script>');
    expect(out).toContain('&lt;script&gt;');
  });

  it('shows "not run" for a model the scan did not use', () => {
    const fractureOnly = html(makeRecord({ mode: 'fracture' }, { analysis_mode: 'fracture', bone_age_months: null }));
    expect(fractureOnly).toMatch(/Bone age[^]*Not run for this scan/);
    const boneOnly = html(makeRecord({ mode: 'bone_age' }, { analysis_mode: 'bone_age', fracture_detected: null, confidence: null, detections: [] }));
    expect(boneOnly).toMatch(/Fracture detection[^]*Not run for this scan/);
    expect(boneOnly).not.toContain('class="box"');
  });

  it('hides every model output when the image may not be a wrist X-ray', () => {
    const warning = 'Warning: this image may not be a wrist X-ray (the image is in colour). Check the image before relying on this result.';
    const out = html(makeRecord({}, { clinical_disclaimer: `AI-assisted finding. ${warning}` }));
    expect(out).toContain('Check this image');
    expect(out).toContain(escapeHtml(UNRELIABLE_RESULT_TEXT));
    expect(out).not.toContain('Top confidence');
    expect(out).not.toContain('9y 0m');
    expect(out).not.toContain('class="box"');
  });

  it('labels the Fusion AI fracture type as an estimate', () => {
    const out = html(makeRecord({ mode: 'fusion' }, { analysis_mode: 'fusion', fracture_type: 'metaphyseal' }));
    expect(out).toContain('Fracture type (AI estimate): Metaphyseal');
  });

  it('falls back to the default disclaimer', () => {
    expect(html(makeRecord({}, { clinical_disclaimer: null }))).toContain(DEFAULT_CLINICAL_DISCLAIMER);
  });
});
