// Test report item 1: when the server flags an image as possibly not a wrist X-ray, the result
// screen must hide bone age as well as the fracture finding.
import { describe, expect, it } from '@jest/globals';
import { DEFAULT_CLINICAL_DISCLAIMER, isUnreliableResult } from '@/app_logic/contract';

const FLAGGED =
  'AI-assisted finding. Decision support only, not a diagnosis. ' +
  'Warning: this image may not be a wrist X-ray (the image is in colour (X-rays are greyscale)). ' +
  'Check the image before relying on this result.';

describe('isUnreliableResult', () => {
  it('is true when the disclaimer carries the X-ray warning', () => {
    expect(isUnreliableResult({ clinical_disclaimer: FLAGGED })).toBe(true);
  });

  it('is false for the normal disclaimer, a missing one, or no result', () => {
    expect(isUnreliableResult({ clinical_disclaimer: DEFAULT_CLINICAL_DISCLAIMER })).toBe(false);
    expect(isUnreliableResult({ clinical_disclaimer: null })).toBe(false);
    expect(isUnreliableResult(null)).toBe(false);
    expect(isUnreliableResult(undefined)).toBe(false);
  });
});
