/**
 * liveUpdates.ts — tells the dashboard when scans or analysis results change.
 *
 * FLOW: Supabase Realtime (postgres_changes on `scans` and `analysis_results`)
 *   -> useScanChanges() -> onChange() -> App.tsx bumps `tick` -> Scans / AiModel
 *   reload through the analysis server, the same way the Refresh button does.
 * Realtime sends a change only when this admin's session can read the row, which
 * is what migration 010 (database_schema/schema_upgrades/010_admin_live_updates.sql)
 * allows. Data is never taken from the realtime message itself.
 */
import { useEffect, useRef, useState } from 'react';
import { supabase } from './api';

/** One scan produces several writes in a row (status, result, status). Wait for the burst to end. */
const DEBOUNCE_MS = 400;

/**
 * Calls `onChange` shortly after any scan or analysis result is inserted, updated or deleted.
 * Returns true while the realtime channel is subscribed, so the page can show "Live".
 * Result goes to: Dashboard in App.tsx (the Live indicator and the reload counter).
 */
export function useScanChanges(onChange: () => void): boolean {
  const [live, setLive] = useState(false);
  // Always calls the latest callback without resubscribing when it changes.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      clearTimeout(timer);
      timer = setTimeout(() => onChangeRef.current(), DEBOUNCE_MS);
    };
    const channel = supabase
      .channel('admin-scan-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scans' }, fire)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'analysis_results' }, fire)
      .subscribe((status) => {
        setLive(status === 'SUBSCRIBED');
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          // The Refresh button still works; the channel retries on its own.
          console.warn('Live updates unavailable:', status);
        }
      });
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, []);

  return live;
}
