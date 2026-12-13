// The server puts a warning in the disclaimer when an upload may not be a wrist X-ray.
// The result screen must show it and must not show a normal finding for that scan.
import { describe, expect, it } from '@jest/globals';
import { DEFAULT_CLINICAL_DISCLAIMER, xrayWarningFrom } from '@/app_logic/contract';

// Same text the server builds (analysis_server/xray_check.py + results.py).
const SERVER_WARNING =
  'AI-assisted finding. Decision support only, not a diagnosis. ' +
  'Warning: this image may not be a wrist X-ray (the image is in colour (X-rays are greyscale)). ' +
  'Check the image before relying on this result.';

describe('xrayWarningFrom', () => {
  it('returns the warning sentence from the server disclaimer', () => {
    const warning = xrayWarningFrom(SERVER_WARNING);
    expect(warning).toBe(
      'Warning: this image may not be a wrist X-ray (the image is in colour (X-rays are greyscale)). Check the image before relying on this result.',
    );
  });

  it('returns null for the normal disclaimer', () => {
    expect(xrayWarningFrom(DEFAULT_CLINICAL_DISCLAIMER)).toBeNull();
  });

  it('returns null for missing or empty text', () => {
    expect(xrayWarningFrom(null)).toBeNull();
    expect(xrayWarningFrom(undefined)).toBeNull();
    expect(xrayWarningFrom('')).toBeNull();
  });

  it('works with each reason the server can give', () => {
    for (const reason of ['the image is almost flat (very little contrast)', 'the image shape is unusual for a wrist X-ray']) {
      const text = `AI-assisted finding. Warning: this image may not be a wrist X-ray (${reason}). Check the image before relying on this result.`;
      expect(xrayWarningFrom(text)).toContain(reason);
    }
  });
});
