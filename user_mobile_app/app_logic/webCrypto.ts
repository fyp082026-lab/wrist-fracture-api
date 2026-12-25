/**
 * Gives supabase-js the two WebCrypto calls it needs on React Native, where Hermes has neither.
 *
 * FLOW: supabase.ts imports this file first -> installWebCrypto() adds crypto.getRandomValues and
 * crypto.subtle.digest('SHA-256') backed by expo-crypto -> supabase-js then makes PKCE code
 * challenges with SHA-256 ("S256") instead of falling back to "plain", and makes the code verifier
 * from secure random bytes instead of Math.random (test report item 5).
 * Platforms that already have WebCrypto (web, Node in tests) are left as they are.
 */
import * as ExpoCrypto from 'expo-crypto';

type MinimalSubtle = { digest: (algorithm: AlgorithmIdentifier, data: BufferSource) => Promise<ArrayBuffer> };

const DIGESTS: Record<string, ExpoCrypto.CryptoDigestAlgorithm> = {
  'SHA-1': ExpoCrypto.CryptoDigestAlgorithm.SHA1,
  'SHA-256': ExpoCrypto.CryptoDigestAlgorithm.SHA256,
  'SHA-384': ExpoCrypto.CryptoDigestAlgorithm.SHA384,
  'SHA-512': ExpoCrypto.CryptoDigestAlgorithm.SHA512,
};

/** Adds whatever part of WebCrypto is missing. Safe to call more than once. */
export function installWebCrypto(target: { crypto?: any } = globalThis as any): void {
  const existing = target.crypto;
  const cryptoObj: any = existing ?? {};
  if (typeof cryptoObj.getRandomValues !== 'function') {
    cryptoObj.getRandomValues = <T extends ArrayBufferView>(array: T): T =>
      ExpoCrypto.getRandomValues(array as any) as unknown as T;
  }
  if (!cryptoObj.subtle || typeof cryptoObj.subtle.digest !== 'function') {
    const subtle: MinimalSubtle = {
      digest: async (algorithm, data) => {
        const name = (typeof algorithm === 'string' ? algorithm : algorithm.name).toUpperCase();
        const alg = DIGESTS[name];
        if (!alg) throw new Error(`Unsupported digest algorithm: ${name}`);
        return ExpoCrypto.digest(alg, data);
      },
    };
    cryptoObj.subtle = subtle;
  }
  if (!existing) {
    Object.defineProperty(target, 'crypto', { value: cryptoObj, configurable: true, writable: true });
  }
}

installWebCrypto();
