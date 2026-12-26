-- 011: follow-up scans. A follow-up scan reuses the patient row of an earlier scan, so the
-- patient's age at the time of each scan is now saved on the scan itself.
--
-- Backward compatible (expand only): the new column is optional. Builds of the app from
-- before this change do not write it; for those scans (and every scan made before this
-- migration) the server and the app fall back to patients.age_months, exactly as before.
-- Existing rows are not touched.
--
-- Safe to run more than once. Rollback: drop index scans_patient_created_idx; then
-- alter table public.scans drop column patient_age_months;

alter table public.scans add column if not exists patient_age_months integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'scans_patient_age_months_check') then
    alter table public.scans add constraint scans_patient_age_months_check
      check (patient_age_months is null or patient_age_months between 1 and 240);
  end if;
end $$;

comment on column public.scans.patient_age_months is
  'Patient age in months when this X-ray was scanned (follow-ups reuse one patient row). Null on older scans: use patients.age_months.';

-- The follow-up comparison lists one patient's scans, oldest first.
create index if not exists scans_patient_created_idx on public.scans (patient_id, created_at);
