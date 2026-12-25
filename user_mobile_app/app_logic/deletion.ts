/**
 * Deleting the user's own data from the app (test report item 6).
 *
 * FLOW: result screen "Delete scan" -> deleteScan(id): removes the X-ray file from storage, then the
 *   `scans` row (the database removes its analysis result and detections with it), then the
 *   patient if no other scan uses it. Row Level Security limits all of this to the user's own rows.
 * Profile "Delete account" -> deleteAccount(): asks the analysis server (DELETE /me) to remove the
 *   X-ray files and the account; the database removes every row of the account with it.
 */
import { supabase } from '@/app_logic/supabase';
import { config } from '@/app_logic/config';
import { STORAGE_BUCKET } from '@/app_logic/contract';

/** Error with a message that is safe to show. */
export class DeletionError extends Error {}

/** Deletes one scan and everything stored for it. Throws DeletionError with a readable message. */
export async function deleteScan(scanId: string): Promise<void> {
  const { data: scan, error: readError } = await supabase
    .from('scans')
    .select('id, image_path, patient_id')
    .eq('id', scanId)
    .maybeSingle();
  if (readError) throw new DeletionError('Could not delete the scan. Check your connection and try again.');
  if (!scan) throw new DeletionError('This scan no longer exists.');

  if (scan.image_path) {
    const { error } = await supabase.storage.from(STORAGE_BUCKET).remove([scan.image_path]);
    if (error) throw new DeletionError('Could not delete the X-ray image. Nothing was deleted; please try again.');
  }

  const { error: scanError } = await supabase.from('scans').delete().eq('id', scanId);
  if (scanError) throw new DeletionError('The image was deleted, but the scan record could not be. Please try again.');

  if (scan.patient_id) {
    const { count } = await supabase
      .from('scans')
      .select('id', { count: 'exact', head: true })
      .eq('patient_id', scan.patient_id);
    // Best effort: a patient left without scans is harmless, so a failure here is not shown.
    if (count === 0) await supabase.from('patients').delete().eq('id', scan.patient_id);
  }
}

/** Deletes the signed-in account through the analysis server. The caller signs out afterwards. */
export async function deleteAccount(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new DeletionError('You are signed out. Sign in again to delete your account.');
  if (!config.analysisApiBaseUrl) throw new DeletionError('The app is not set up to reach the server.');
  let response: Response;
  try {
    response = await fetch(`${config.analysisApiBaseUrl}/me`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new DeletionError('No internet connection. Please check your network and try again.');
  }
  if (response.ok) return;
  if (response.status === 403) throw new DeletionError('Administrator accounts cannot be deleted from the app.');
  if (response.status === 401) throw new DeletionError('Your sign-in has expired. Sign in again, then delete your account.');
  throw new DeletionError('The account could not be deleted. Please try again later.');
}
