// Test report item 5: on the phone there is no WebCrypto, so supabase-js fell back to "plain" PKCE.
// installWebCrypto() must give it SHA-256 so the code challenge is S256.
import { describe, expect, it, jest } from '@jest/globals';
import { createHash } from 'crypto';

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA384: 'SHA-384', SHA512: 'SHA-512' },
  getRandomValues: (a: any) => require('crypto').randomFillSync(a),
  digest: async (alg: string, data: any) => {
    const buf = require('crypto').createHash(alg.replace('-', '').toLowerCase()).update(Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength)).digest();
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  },
}));

import { installWebCrypto } from '@/app_logic/webCrypto';

describe('installWebCrypto', () => {
  it('adds getRandomValues and SHA-256 digest where crypto is missing', async () => {
    const target: { crypto?: any } = {};
    installWebCrypto(target);
    const bytes = target.crypto.getRandomValues(new Uint8Array(16));
    expect(bytes.some((b: number) => b !== 0)).toBe(true);
    const hash = await target.crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc'));
    expect(Buffer.from(hash).toString('hex')).toBe(createHash('sha256').update('abc').digest('hex'));
  });

  it('makes supabase-js produce an S256 code challenge, not plain', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
    try {
      // As on the phone: no WebCrypto at all, so supabase-js would warn and return the verifier.
      const helpers = require('@supabase/auth-js/dist/main/lib/helpers');
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await helpers.generatePKCEChallenge('verifier-123')).toBe('verifier-123');
      installWebCrypto(globalThis as any);
      const challenge = await helpers.generatePKCEChallenge('verifier-123');
      const expected = createHash('sha256').update('verifier-123').digest('base64url');
      expect(challenge).toBe(expected);
      warn.mockRestore();
    } finally {
      if (saved) Object.defineProperty(globalThis, 'crypto', saved);
    }
  });

  it('leaves an existing WebCrypto alone', () => {
    const subtle = { digest: jest.fn() };
    const target: { crypto?: any } = { crypto: { getRandomValues: jest.fn(), subtle } };
    installWebCrypto(target);
    expect(target.crypto.subtle).toBe(subtle);
  });
});
