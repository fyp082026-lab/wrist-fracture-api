-- 010: live updates on the admin website, without giving admins direct table access.
--
-- Design: the database sends a private "scan changed" signal. Admins receive
-- it; nothing else is sent. The admin site then reloads its data through the
-- analysis server, the same way the Refresh button does. The signal carries
-- no patient data.
--
-- What this does:
--   1. Removes the admin SELECT policies on scans and analysis_results (an
--      earlier version of this migration added them). Admins read scans only
--      through the server, as before.
--   2. Removes scans and analysis_results from the supabase_realtime
--      publication (an earlier version added them), so their row changes are
--      no longer sent to any client.
--   3. Adds statement-level triggers on scans and analysis_results that send
--      the signal 'scan_changed' on the private topic 'admin-scan-changes'.
--   4. Lets only admins (checked against public.profiles, the same rule the
--      server uses) receive messages on that topic, through a policy on
--      realtime.messages.
--
-- Safe to run more than once. NOT APPLIED to the live database yet: the owner
-- must approve it first. The live project already has the first version of
-- this migration applied, so running this file undoes the admin table policies.
begin;

-- 1. No direct admin read of scans or results.
drop policy if exists "Admins can view all scans" on public.scans;
drop policy if exists "Admins can view all analysis results" on public.analysis_results;

-- 2. Take both tables out of the realtime publication when they are in it.
do $$
declare
  t text;
begin
  foreach t in array array['scans', 'analysis_results'] loop
    if exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;

-- 3. The signal. Runs once per statement that changes scans or analysis_results.
create or replace function public.notify_admin_scan_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send('{}'::jsonb, 'scan_changed', 'admin-scan-changes', true);
  return null;
end;
$$;

drop trigger if exists scans_admin_signal on public.scans;
create trigger scans_admin_signal
  after insert or update or delete on public.scans
  for each statement execute function public.notify_admin_scan_changed();

drop trigger if exists analysis_results_admin_signal on public.analysis_results;
create trigger analysis_results_admin_signal
  after insert or update or delete on public.analysis_results
  for each statement execute function public.notify_admin_scan_changed();

-- The function runs with its creator's rights, so nobody else may call it over the
-- REST API (a visitor could otherwise make admin pages reload). Triggers still run it.
revoke execute on function public.notify_admin_scan_changed() from public, anon, authenticated;

-- 4. Only admins may receive the signal topic.
drop policy if exists "Admins receive scan change signals" on realtime.messages;
create policy "Admins receive scan change signals" on realtime.messages
  for select to authenticated
  using (
    realtime.topic() = 'admin-scan-changes'
    and extension = 'broadcast'
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'admin'
    )
  );

commit;
