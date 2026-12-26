/**
 * liveUpdates.ts — tells the dashboard when a scan or analysis result changed.
 *
 * FLOW: a database trigger sends a private "scan_changed" signal (migration 010,
 *   database_schema/schema_upgrades/010_admin_live_updates.sql) ->
 *   useScanChanges() -> onChange() -> App.tsx bumps `tick` -> Scans / AiModel
 *   reload through the analysis server, the same way the Refresh button does.
 * The signal carries no data. Only a signed-in admin can subscribe to it, and
 * admins read scan data only through the server, never directly from the tables.
 */
import { useEffect, useRef, useState } from 'react';
import { supabase } from './api';
/** One scan produces several writes in a row (status, result, status). Wait for the burst to end. */
const DEBOUNCE_MS = 400;
const TOPIC = 'admin-scan-changes';
/**
 * Calls `onChange` shortly after a scan or analysis result changes.
 * Returns true while the private channel is subscribed, so the page can show "Live".
 * Result goes to: Dashboard in App.tsx (the Live indicator and the reload counter).
 */
export function useScanChanges(onChange) {
    const [live, setLive] = useState(false);
    // Always calls the latest callback without resubscribing when it changes.
    const onChangeRef = useRef(onChange);
    useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);
    useEffect(() => {
        let timer;
        const fire = () => {
            clearTimeout(timer);
            timer = setTimeout(() => onChangeRef.current(), DEBOUNCE_MS);
        };
        const channel = supabase
            .channel(TOPIC, { config: { private: true } })
            .on('broadcast', { event: 'scan_changed' }, fire)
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
