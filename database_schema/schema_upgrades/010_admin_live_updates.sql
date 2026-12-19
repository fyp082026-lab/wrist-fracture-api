-- 010: live updates on the admin website.
--
-- Why: the admin console shows new scans only after a reload. It will now
-- subscribe to Supabase Realtime changes on `scans` and `analysis_results`.
-- Realtime sends a change only if the subscriber can SELECT that row under
-- RLS, and until now only the owning user could. So this migration:
--   1. lets an admin SELECT all scans and analysis results (role checked
--      against public.profiles, the same rule as analysis_server/main.py);
--   2. adds both tables to the supabase_realtime publication.
-- Users still see only their own rows. The analysis server (service role)
-- is unaffected.
--
-- Safe to run more than once. NOT APPLIED YET: run it in the Supabase SQL
-- editor only after the owner approves. Apply it before the admin website
-- that subscribes to these tables is deployed.
begin;

drop policy if exists "Admins can view all scans" on public.scans;
create policy "Admins can view all scans" on public.scans
  for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ));

drop policy if exists "Admins can view all analysis results" on public.analysis_results;
create policy "Admins can view all analysis results" on public.analysis_results
  for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ));

-- ALTER PUBLICATION ... ADD TABLE fails if the table is already a member,
-- so add each table only when it is missing.
do $$
declare
  t text;
begin
  foreach t in array array['scans', 'analysis_results'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;
