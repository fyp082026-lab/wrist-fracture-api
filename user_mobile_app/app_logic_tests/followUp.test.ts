// Unit tests for app_logic/followUp.ts: linking a patient's scans and comparing two of them.
// Run with `npm test`; nothing here touches the network or the database.
import { describe, expect, it } from '@jest/globals';
import {
  ageAtScan,
  changeBetween,
  daysBetween,
  defaultComparePair,
  gapText,
  matchesPatientSearch,
  monthsBetween,
  pickForCompare,
  suggestFollowUpAge,
  summarizePatients,
  type CompareResult,
} from '@/app_logic/followUp';

const patients = [
  { id: 'p1', patient_code: 'P-0001', gender: 'M' as const, age_months: 100 },
  { id: 'p2', patient_code: 'P-0002', gender: 'F' as const, age_months: 60 },
  { id: 'p3', patient_code: 'P-0003', gender: 'F' as const, age_months: 30 }, // no scans
];
const scans = [
  { id: 's1', patient_id: 'p1', created_at: '2026-11-01T10:00:00Z', patient_age_months: null },
  { id: 's3', patient_id: 'p1', created_at: '2026-12-20T10:00:00Z', patient_age_months: 102 },
  { id: 's2', patient_id: 'p2', created_at: '2026-12-01T10:00:00Z', patient_age_months: null },
  { id: 's4', patient_id: null, created_at: '2026-12-21T10:00:00Z', patient_age_months: 40 },
];

describe('ageAtScan', () => {
  it("uses the scan's own age and falls back to the patient's age", () => {
    expect(ageAtScan({ patient_age_months: 102 }, { age_months: 100 })).toBe(102);
    expect(ageAtScan({ patient_age_months: null }, { age_months: 100 })).toBe(100);
  });
});

describe('summarizePatients', () => {
  it('groups scans by patient, newest patient first, and skips patients without scans', () => {
    const out = summarizePatients(patients, scans);
    expect(out.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(out[0]).toMatchObject({
      patient_code: 'P-0001',
      scanCount: 2,
      latestAgeMonths: 102,
      firstScanAt: '2026-11-01T10:00:00Z',
      lastScanAt: '2026-12-20T10:00:00Z',
    });
    expect(out[1]).toMatchObject({ scanCount: 1, latestAgeMonths: 60 });
  });
  it('searches by patient code, ignoring case and spaces', () => {
    expect(matchesPatientSearch({ patient_code: 'P-0002' }, ' p-0002 ')).toBe(true);
    expect(matchesPatientSearch({ patient_code: 'P-0002' }, '0001')).toBe(false);
    expect(matchesPatientSearch({ patient_code: null }, '')).toBe(true);
  });
});

describe('suggested age of a follow-up', () => {
  it('counts whole months since the last scan', () => {
    expect(monthsBetween('2026-10-15T10:00:00Z', new Date('2026-12-14T10:00:00Z'))).toBe(1);
    expect(monthsBetween('2026-10-15T10:00:00Z', new Date('2026-12-15T10:00:00Z'))).toBe(2);
    expect(monthsBetween('2026-12-20T10:00:00Z', new Date('2026-12-01T10:00:00Z'))).toBe(0);
  });
  it('adds them to the last age, within 1 month and 20 years', () => {
    expect(suggestFollowUpAge(100, '2026-10-15T10:00:00Z', new Date('2026-12-26T10:00:00Z'))).toBe(102);
    expect(suggestFollowUpAge(239, '2026-01-01T10:00:00Z', new Date('2026-12-26T10:00:00Z'))).toBe(240);
  });
});

describe('comparison helpers', () => {
  it('counts whole days between scans and words the gap', () => {
    expect(daysBetween('2026-12-01T10:00:00Z', '2026-12-15T09:00:00Z')).toBe(14);
    expect(gapText(0)).toBe('Same day');
    expect(gapText(1)).toBe('1 day');
    expect(gapText(14)).toBe('14 days');
    expect(gapText(91)).toBe('about 3 months');
  });
  it('compares the oldest and the newest scan first', () => {
    expect(defaultComparePair(1)).toBeNull();
    expect(defaultComparePair(2)).toEqual([0, 1]);
    expect(defaultComparePair(5)).toEqual([0, 4]);
  });
  it('swaps a tapped scan in for the nearer one, keeping time order', () => {
    expect(pickForCompare([0, 4], 1)).toEqual([1, 4]);
    expect(pickForCompare([0, 4], 3)).toEqual([0, 3]);
    expect(pickForCompare([1, 4], 4)).toEqual([1, 4]);
    expect(pickForCompare([2, 3], 0)).toEqual([0, 3]);
  });
});

describe('changeBetween', () => {
  const r = (fracture: boolean | null, confidence: number | null, boxes = 1, disclaimer: string | null = null): CompareResult => ({
    fracture_detected: fracture,
    confidence,
    detections: Array.from({ length: fracture ? boxes : 0 }),
    clinical_disclaimer: disclaimer,
  });
  const warning = 'Warning: this image may not be a wrist X-ray (the image is in colour). Check the image before relying on this result.';

  it('says what the AI suggested on each X-ray, never healing or a diagnosis', () => {
    const cases = [
      changeBetween(r(true, 0.9), r(false, 0.1)),
      changeBetween(r(false, 0.1), r(true, 0.8)),
      changeBetween(r(false, 0.1), r(false, 0.1)),
      changeBetween(r(true, 0.9, 2), r(true, 0.4)),
    ];
    expect(cases[0]).toBe('The AI suggested a fracture on the earlier X-ray and none on the later one.');
    expect(cases[1]).toBe('The AI suggested no fracture on the earlier X-ray but a fracture on the later one.');
    expect(cases[2]).toBe('The AI suggested no fracture on either X-ray.');
    expect(cases[3]).toBe('The AI suggested a fracture on both X-rays: 2 regions at 90% top confidence earlier, 1 region at 40% later.');
    for (const c of cases) expect(c).not.toMatch(/heal|diagnos|clinician|doctor/i);
  });
  it('does not compare when a result is missing, flagged or not run', () => {
    expect(changeBetween(null, r(false, 0.1))).toMatch(/no result/);
    expect(changeBetween(r(true, 0.9, 1, `AI-assisted finding. ${warning}`), r(false, 0.1))).toMatch(/may not be a wrist X-ray/);
    expect(changeBetween(r(null, null), r(false, 0.1))).toMatch(/only the bone age/);
  });
});
