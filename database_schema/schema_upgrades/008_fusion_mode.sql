-- 008: allow the "fusion" analysis mode (Fusion AI: fracture type of each box).
-- NOT APPLIED YET. Apply only after the owner approves. Apply it BEFORE deploying the server or app
-- that send "fusion", otherwise the scan update is refused by the database.
begin;
alter table public.scans drop constraint if exists scans_analysis_mode_check;
alter table public.scans add constraint scans_analysis_mode_check
  check (analysis_mode in ('fracture', 'bone_age', 'both', 'fusion'));
alter table public.analysis_results drop constraint if exists analysis_results_analysis_mode_check;
alter table public.analysis_results add constraint analysis_results_analysis_mode_check
  check (analysis_mode in ('fracture', 'bone_age', 'both', 'fusion'));
commit;
