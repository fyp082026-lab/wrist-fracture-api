// Unit tests for app_logic/records.ts: scan status and the Home screen counters.
// Run with `npm test`; nothing here touches the network or the real database.
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@/app_logic/supabase', () => ({ supabase: {} }));
import { effectiveStatus, summarize, type ScanListItem } from '@/app_logic/records';

const scan = (status: ScanListItem['status'], fracture?: boolean): ScanListItem => ({
  id: Math.random().toString(36),
  status,
  mode: 'both',
  created_at: '2026-10-17T10:00:00Z',
  image_path: 'u/s.jpg',
  patient: null,
  result: fracture === undefined ? null : { fracture_detected: fracture, confidence: 0.9, bone_age_months: 100, clinical_disclaimer: null },
});

describe('summarize', () => {
  it('counts statuses and suggested fractures', () => {
    const s = summarize([scan('completed', true), scan('completed', false), scan('analyzing'), scan('uploaded'), scan('failed')]);
    expect(s).toEqual({ total: 5, completed: 2, fractures: 1, pending: 2, failed: 1 });
  });
  it('handles an empty history', () => {
    expect(summarize([])).toEqual({ total: 0, completed: 0, fractures: 0, pending: 0, failed: 0 });
  });
});

const flagged = (): ScanListItem => ({
  ...scan('completed', true),
  result: {
    fracture_detected: true,
    confidence: 0.39,
    bone_age_months: null,
    clinical_disclaimer:
      'AI-assisted finding. Decision support only, not a diagnosis. Warning: this image may not be a wrist X-ray (the image is in colour (X-rays are greyscale)). Check the image before relying on this result.',
  },
});

describe('flagged scans in the history', () => {
  it('are not counted as suggested fractures on the Home counters', () => {
    const s = summarize([scan('completed', true), flagged()]);
    expect(s.fractures).toBe(1);
    expect(s.completed).toBe(2);
  });
});

describe('effectiveStatus', () => {
  it('shows a scan with a saved result as completed, whatever its status column says', () => {
    expect(effectiveStatus('failed', true)).toBe('completed');
    expect(effectiveStatus('analyzing', true)).toBe('completed');
  });

  it('keeps the stored status when there is no result', () => {
    expect(effectiveStatus('failed', false)).toBe('failed');
    expect(effectiveStatus('uploaded', false)).toBe('uploaded');
  });
});

describe('effectiveStatus for old uploads', () => {
  const now = Date.parse('2026-12-19T07:00:00Z');
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

  it('shows an upload older than 15 minutes as not analysed', () => {
    expect(effectiveStatus('uploaded', false, ago(16), now)).toBe('not_analysed');
    expect(effectiveStatus('uploaded', false, ago(60 * 24), now)).toBe('not_analysed');
  });

  it('keeps a recent upload as uploaded', () => {
    expect(effectiveStatus('uploaded', false, ago(14), now)).toBe('uploaded');
    expect(effectiveStatus('uploaded', false, ago(0), now)).toBe('uploaded');
  });

  it('never changes an analysing, failed or completed scan', () => {
    expect(effectiveStatus('analyzing', false, ago(120), now)).toBe('analyzing');
    expect(effectiveStatus('failed', false, ago(120), now)).toBe('failed');
    expect(effectiveStatus('uploaded', true, ago(120), now)).toBe('completed');
  });

  it('keeps the stored status when the creation time is unknown', () => {
    expect(effectiveStatus('uploaded', false, null, now)).toBe('uploaded');
    expect(effectiveStatus('uploaded', false, 'not a date', now)).toBe('uploaded');
  });
});

// Test report item 2: a flagged scan has no valid finding, so it is listed only under "Needs review".
import { matchesHistoryFilter } from '@/app_logic/records';
const FLAG_TEXT =
  'AI-assisted finding. Warning: this image may not be a wrist X-ray (the image is in colour (X-rays are greyscale)). Check the image before relying on this result.';
const withResult = (fracture: boolean, disclaimer: string | null): ScanListItem => ({
  ...scan('completed', fracture),
  result: { fracture_detected: fracture, confidence: 0.8, bone_age_months: 120, clinical_disclaimer: disclaimer },
});

describe('matchesHistoryFilter', () => {
  it('keeps flagged scans out of Fracture suggested and No fracture', () => {
    for (const fracture of [true, false]) {
      const s = withResult(fracture, FLAG_TEXT);
      expect(matchesHistoryFilter(s, 'fracture')).toBe(false);
      expect(matchesHistoryFilter(s, 'clear')).toBe(false);
      expect(matchesHistoryFilter(s, 'review')).toBe(true);
      expect(matchesHistoryFilter(s, 'all')).toBe(true);
    }
  });
  it('files normal results by their finding', () => {
    expect(matchesHistoryFilter(withResult(true, null), 'fracture')).toBe(true);
    expect(matchesHistoryFilter(withResult(false, null), 'clear')).toBe(true);
    expect(matchesHistoryFilter(withResult(false, null), 'review')).toBe(false);
  });
  it('files pending and failed scans by status', () => {
    expect(matchesHistoryFilter(scan('analyzing'), 'pending')).toBe(true);
    expect(matchesHistoryFilter(scan('failed'), 'failed')).toBe(true);
    expect(matchesHistoryFilter(scan('failed'), 'clear')).toBe(false);
  });
});
