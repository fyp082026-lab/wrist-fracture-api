// Test report item 6: in-app delete for a scan and for the account.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockCalls: string[] = [];
let mockScanRow: any = { id: 's1', image_path: 'u1/s1.jpg', patient_id: 'p1' };
let mockOtherScans = 0;
let mockRemoveError: any = null;

jest.mock('@/app_logic/config', () => ({ config: { analysisApiBaseUrl: 'https://api.test', analyzeUrl: 'https://api.test/analyze' } }));
jest.mock('@/app_logic/supabase', () => {
  const table = (name: string) => {
    const q: any = {
      _op: 'select',
      select: (_c: string, opts?: any) => { q._head = opts?.head; return q; },
      delete: () => { q._op = 'delete'; return q; },
      eq: (col: string, val: string) => {
        if (q._op === 'delete') { mockCalls.push(`delete ${name} ${col}=${val}`); return Promise.resolve({ error: null }); }
        if (q._head) return Promise.resolve({ count: mockOtherScans, error: null });
        return q;
      },
      maybeSingle: () => Promise.resolve({ data: mockScanRow, error: null }),
    };
    return q;
  };
  return {
    supabase: {
      from: table,
      storage: { from: () => ({ remove: (paths: string[]) => { mockCalls.push(`remove ${paths.join(',')}`); return Promise.resolve({ error: mockRemoveError }); } }) },
      auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'tok' } } }) },
    },
  };
});

import { deleteAccount, deleteScan } from '@/app_logic/deletion';

beforeEach(() => {
  mockCalls.length = 0;
  mockScanRow = { id: 's1', image_path: 'u1/s1.jpg', patient_id: 'p1' };
  mockOtherScans = 0;
  mockRemoveError = null;
});

describe('deleteScan', () => {
  it('removes the image, then the scan, then the now-unused patient', async () => {
    await deleteScan('s1');
    expect(mockCalls).toEqual(['remove u1/s1.jpg', 'delete scans id=s1', 'delete patients id=p1']);
  });
  it('keeps a patient that other scans still use', async () => {
    mockOtherScans = 2;
    await deleteScan('s1');
    expect(mockCalls).toEqual(['remove u1/s1.jpg', 'delete scans id=s1']);
  });
  it('deletes nothing else when the image cannot be removed', async () => {
    mockRemoveError = { message: 'down' };
    await expect(deleteScan('s1')).rejects.toThrow(/Nothing was deleted/);
    expect(mockCalls).toEqual(['remove u1/s1.jpg']);
  });
  it('says so when the scan is already gone', async () => {
    mockScanRow = null;
    await expect(deleteScan('s1')).rejects.toThrow(/no longer exists/);
  });
});

describe('deleteAccount', () => {
  it('mockCalls DELETE /me with the sign-in token', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200 })) as any;
    (globalThis as any).fetch = fetchMock;
    await deleteAccount();
    expect(fetchMock).toHaveBeenCalledWith('https://api.test/me', { method: 'DELETE', headers: { Authorization: 'Bearer tok' } });
  });
  it('explains a refusal for admin accounts', async () => {
    (globalThis as any).fetch = jest.fn(async () => ({ ok: false, status: 403 }));
    await expect(deleteAccount()).rejects.toThrow(/Administrator/);
  });
});
