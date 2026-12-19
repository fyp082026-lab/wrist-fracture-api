// Tests for what runAnalysisPipeline() leaves in the database when the server is not reached.
// Nothing here touches the network or the real database: Supabase, fetch and the image code are mocked.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

// Fake Supabase. The state lives inside the mocked module (jest.mock is hoisted above any
// top-level const, so the state cannot be declared outside the factory).
jest.mock('@/app_logic/supabase', () => {
  const state = {
    scanStatus: 'uploaded' as string,
    updates: [] as { payload: unknown; filters: [string, unknown][] }[],
    failUpdates: false,
  };
  const respond = (op: any) => {
    if (op.table === 'scans' && op.action === 'update') {
      state.updates.push({ payload: op.payload, filters: op.filters });
      if (state.failUpdates) return { data: null, error: { message: 'update refused' } };
      const guarded = op.filters.some(([c, v]: [string, unknown]) => c === 'status' && v === state.scanStatus);
      if (guarded) state.scanStatus = op.payload.status;
      return { data: null, error: null };
    }
    if (op.table === 'scans') {
      return {
        data: {
          id: 'scan-1',
          status: state.scanStatus,
          image_path: 'user-1/scan-1.jpg',
          analysis_mode: 'both',
          created_at: new Date().toISOString(),
          patient_id: 'p-1',
          patients: { age_months: 100, gender: 'M', patient_code: 'P-1' },
        },
        error: null,
      };
    }
    return { data: [], error: null };
  };
  const builder = (table: string) => {
    const op: any = { table, filters: [] as [string, unknown][], action: 'select', payload: undefined };
    const chain: any = {
      select: () => chain,
      eq: (c: string, v: unknown) => {
        op.filters.push([c, v]);
        return chain;
      },
      in: () => chain,
      order: () => chain,
      limit: () => chain,
      update: (payload: unknown) => {
        op.action = 'update';
        op.payload = payload;
        return chain;
      },
      maybeSingle: async () => respond(op),
      single: async () => respond(op),
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(respond(op)).then(resolve, reject),
    };
    return chain;
  };
  return {
    supabase: {
      __state: state,
      from: (table: string) => builder(table),
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: 'token',
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: { id: 'user-1' },
            },
          },
        }),
        refreshSession: async () => ({ data: { session: null }, error: null }),
      },
      storage: {
        from: () => ({
          // The X-ray is already in the bucket, so no upload is needed.
          list: async () => ({ data: [{ name: 'scan-1.jpg', metadata: { size: 10 } }], error: null }),
          upload: async () => ({ error: null }),
        }),
      },
    },
  };
});

jest.mock('@/app_logic/config', () => ({
  config: { analyzeUrl: 'https://server.test/analyze', supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', analysisApiBaseUrl: 'https://server.test' },
}));
jest.mock('@/app_logic/devLogger', () => ({ devLog: () => {}, devLogStart: () => 0 }));
jest.mock('@/app_logic/imageIntake', () => ({
  ImageIntakeError: class extends Error {},
  prepareImageForUpload: async () => ({ data: new Uint8Array(0) }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000000' }));

import { supabase } from '@/app_logic/supabase';
import { AnalysisServiceError, runAnalysisPipeline } from '@/app_logic/analysis';

const state = (supabase as any).__state as {
  scanStatus: string;
  updates: { payload: unknown; filters: [string, unknown][] }[];
  failUpdates: boolean;
};

const SCAN_ID = '11111111-2222-4333-8444-555555555555';

function input() {
  return { scanId: SCAN_ID, imageUri: null, mode: 'both' as const };
}

beforeEach(() => {
  state.scanStatus = 'uploaded';
  state.updates.length = 0;
  state.failUpdates = false;
  (globalThis as any).fetch = jest.fn(async () => {
    throw new TypeError('Network request failed');
  });
});

describe('runAnalysisPipeline when the server is never reached', () => {
  it('marks the scan failed after both tries, but only while it is still uploaded', async () => {
    const err = await runAnalysisPipeline(input()).catch((e) => e);

    expect(err).toBeInstanceOf(AnalysisServiceError);
    expect(err.type).toBe('server_unreachable');
    expect((globalThis as any).fetch).toHaveBeenCalledTimes(2);
    expect(state.scanStatus).toBe('failed');
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].payload).toEqual({ status: 'failed' });
    // The guard: the update only applies to a scan the server has not started.
    expect(state.updates[0].filters).toContainEqual(['status', 'uploaded']);
  });

  it('still reports the real error when the failed-status update is refused', async () => {
    state.failUpdates = true;

    const err = await runAnalysisPipeline(input()).catch((e) => e);

    expect(err).toBeInstanceOf(AnalysisServiceError);
    expect(err.type).toBe('server_unreachable');
    expect(state.scanStatus).toBe('uploaded');
  });

  it('does not mark the scan failed when the server answers with an error itself', async () => {
    (globalThis as any).fetch = jest.fn(async () => ({
      status: 500,
      ok: false,
      json: async () => ({ detail: 'internal' }),
    }));

    const err = await runAnalysisPipeline(input()).catch((e) => e);

    expect(err.type).toBe('analysis_failed');
    // The server reached the scan and owns its status, so the client leaves it alone.
    expect(state.updates).toHaveLength(0);
    expect(state.scanStatus).toBe('uploaded');
  });

  it('shows the not-an-X-ray message for a 415 and does not retry or mark the scan failed', async () => {
    (globalThis as any).fetch = jest.fn(async () => ({
      status: 415,
      ok: false,
      json: async () => ({ detail: 'internal' }),
    }));

    const err = await runAnalysisPipeline(input()).catch((e) => e);

    expect(err).toBeInstanceOf(AnalysisServiceError);
    expect(err.type).toBe('invalid_image');
    expect(err.friendlyMessage).toMatch(/does not look like a wrist X-ray/);
    expect((globalThis as any).fetch).toHaveBeenCalledTimes(1);
    // The server marks the scan failed itself when it refuses the image.
    expect(state.updates).toHaveLength(0);
  });
});
