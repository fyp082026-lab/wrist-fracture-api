-- =============================================================================
-- PediaFracture - Supabase setup (matches the LIVE project as of 2026-12-13)
-- =============================================================================
-- Run in Supabase: SQL Editor -> New query -> paste all -> Run.
-- Creates everything a NEW project needs. Safe to run again. An existing
-- project is upgraded with database_schema/schema_upgrades/ instead.
--
-- Regenerated from the live database with read-only queries (information_schema,
-- pg_constraint, pg_policies, pg_trigger, pg_proc). Changes to the live database
-- go in schema_upgrades/ and are applied only after approval.
--
-- One table holds every account:   public.profiles (role = 'user' | 'admin')
--   user  -> mobile app (scans X-rays)
--   admin -> admin website (sees every account and scan)
-- The database only enforces OWNERSHIP ("your own rows"). What each role may
-- do is decided in code: the API server and both apps read profiles.role.
--
-- Analysis modes include 'fusion' (schema_upgrades/008_fusion_mode.sql). Apply 008 to an existing project.
--
-- KNOWN ISSUES, kept as they are until a migration fixes them:
--   * analysis_results has duplicate columns: gradcam_path / grad_cam_path and
--     fracture_confidence / confidence. The API writes fracture_confidence and confidence.
--   * detections_fracture_type_check allows growth_plate/shaft only (migration 007 replaces it).
--   * analysis_results.fracture_type has no check (migration 007 adds one).
--   * scans has no updated_at trigger, so updated_at stays at the insert time.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ACCOUNTS
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  hospital    text,
  role        text not null default 'user' check (role in ('user', 'admin')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- A profile row is created for every new account, with role 'user'.
create or replace function public.handle_new_user() returns trigger language plpgsql
security definer set search_path to 'public' as $function$
begin
  insert into public.profiles (id, full_name, hospital, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    nullif(new.raw_user_meta_data ->> 'hospital', ''),
    'user'
  )
  on conflict (id) do nothing;
  return new;
exception when others then
  raise warning 'handle_new_user: %', sqlerrm;
  return new;
end;
$function$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 2. PATIENTS (age and sex are read by the API from this row)
-- -----------------------------------------------------------------------------
create table if not exists public.patients (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  patient_code text,
  -- "sex" is kept for builds of the app from before the rename; it always equals
  -- "gender" (see the trigger below). Drop "sex" once no such build is in use.
  sex          text not null constraint patients_sex_check check (sex in ('M', 'F')),
  gender       text not null constraint patients_gender_check check (gender in ('M', 'F')),
  age_months   integer not null check (age_months between 1 and 240),
  created_at   timestamptz not null default now()
);
-- Keep the two columns equal. An insert that sets only one of them fills the other.
-- An update changes the other column to match whichever one was changed.
-- If a write sets the two to different values, it is refused rather than guessed.
create or replace function public.sync_patient_gender_sex()
returns trigger
language plpgsql
as $$
declare
  gender_changed boolean;
  sex_changed boolean;
begin
  if tg_op = 'INSERT' then
    if new.gender is null then
      new.gender := new.sex;
    elsif new.sex is null then
      new.sex := new.gender;
    elsif new.gender <> new.sex then
      raise exception 'patients.gender (%) and patients.sex (%) do not match', new.gender, new.sex
        using errcode = 'check_violation';
    end if;
  else
    gender_changed := new.gender is distinct from old.gender;
    sex_changed := new.sex is distinct from old.sex;
    if gender_changed and sex_changed then
      if new.gender <> new.sex then
        raise exception 'patients.gender (%) and patients.sex (%) do not match', new.gender, new.sex
          using errcode = 'check_violation';
      end if;
    elsif gender_changed then
      new.sex := new.gender;
    elsif sex_changed then
      new.gender := new.sex;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists patients_sync_gender_sex on public.patients;
create trigger patients_sync_gender_sex
  before insert or update on public.patients
  for each row execute function public.sync_patient_gender_sex();

create index if not exists patients_user_id_idx on public.patients (user_id);
create unique index if not exists patients_user_code_unique
  on public.patients (user_id, patient_code) where patient_code is not null;

-- Codes are assigned by the database, never typed in: the next free P-#### for each user.
create or replace function public.assign_patient_code() returns trigger language plpgsql as $function$
begin
  new.patient_code := 'P-' || lpad((coalesce((select max(substring(patient_code from '^P-([0-9]+)$')::int) from public.patients where user_id = new.user_id), 0) + 1)::text, 4, '0');
  return new;
end $function$;

drop trigger if exists patients_assign_code on public.patients;
create trigger patients_assign_code before insert on public.patients
  for each row execute function public.assign_patient_code();

-- -----------------------------------------------------------------------------
-- 3. SCANS (one per uploaded X-ray)
-- -----------------------------------------------------------------------------
create table if not exists public.scans (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  patient_id    uuid references public.patients (id) on delete set null,
  image_path    text not null,
  status        text not null default 'uploaded'
                check (status in ('uploaded', 'analyzing', 'completed', 'failed')),
  analysis_mode text not null default 'both'
                check (analysis_mode in ('fracture', 'bone_age', 'both', 'fusion')),
  -- Age at the time of this scan (011). Null on older scans: use patients.age_months.
  patient_age_months integer
                constraint scans_patient_age_months_check
                check (patient_age_months is null or patient_age_months between 1 and 240),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists scans_user_created_idx on public.scans (user_id, created_at desc);
create index if not exists scans_status_idx on public.scans (status);
create index if not exists scans_patient_created_idx on public.scans (patient_id, created_at);

-- -----------------------------------------------------------------------------
-- 4. RESULTS (one per scan)
-- -----------------------------------------------------------------------------
create table if not exists public.analysis_results (
  id                  uuid primary key default gen_random_uuid(),
  scan_id             uuid not null unique references public.scans (id) on delete cascade,
  user_id             uuid not null references auth.users (id) on delete cascade,
  analysis_mode       text not null default 'both'
                      check (analysis_mode in ('fracture', 'bone_age', 'both', 'fusion')),
  fracture_detected   boolean,
  fracture_confidence numeric,          -- duplicate of confidence (see known issues)
  confidence          double precision,
  fracture_type       text,             -- no check yet (migration 007 adds one)
  detections          jsonb not null default '[]'::jsonb,
  bone_age_months     numeric,
  low_confidence      boolean not null default false,
  model_version       text,
  gradcam_path        text,             -- duplicate of grad_cam_path (see known issues)
  grad_cam_path       text,
  clinical_disclaimer text,
  created_at          timestamptz not null default now()
);
create index if not exists analysis_results_user_idx on public.analysis_results (user_id);

-- -----------------------------------------------------------------------------
-- 5. DETECTIONS (one row per box; not written by the current API)
-- -----------------------------------------------------------------------------
create table if not exists public.detections (
  id                   uuid primary key default gen_random_uuid(),
  scan_id              uuid not null references public.scans (id) on delete cascade,
  user_id              uuid not null references auth.users (id) on delete cascade,
  x1 numeric, y1 numeric, x2 numeric, y2 numeric,
  class                text,
  confidence           numeric,
  fracture_type        text check (fracture_type is null or fracture_type in ('growth_plate', 'shaft')),
  type_confidence      numeric,
  bone_age_used_months numeric
);

-- -----------------------------------------------------------------------------
-- 5b. SCAN FEEDBACK (admin right/wrong review of the AI finding; migration 012)
-- Written and read only by the analysis server's admin API (service role).
-- -----------------------------------------------------------------------------
create table if not exists public.scan_feedback (
  scan_id              uuid primary key references public.scans (id) on delete cascade,
  verdict              text not null check (verdict in ('correct', 'false_alarm', 'missed', 'wrong_place')),
  type_correct         boolean,
  note                 text check (note is null or char_length(note) <= 500),
  ai_fracture_detected boolean,
  ai_confidence        real,
  ai_fracture_type     text,
  reviewed_by          uuid references auth.users (id) on delete set null,
  reviewed_at          timestamptz not null default now()
);
create index if not exists scan_feedback_reviewed_at_idx on public.scan_feedback (reviewed_at desc);

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (ownership only)
-- -----------------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.patients         enable row level security;
alter table public.scans            enable row level security;
alter table public.analysis_results enable row level security;
alter table public.detections       enable row level security;
alter table public.scan_feedback    enable row level security; -- no policies: server only
revoke all on public.scan_feedback from anon, authenticated;

create policy "Users can view own profile" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "Users can insert own profile" on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy "Users can update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "Users can select own patients" on public.patients
  for select to authenticated using (user_id = auth.uid());
create policy "Users can insert own patients" on public.patients
  for insert to authenticated with check (user_id = auth.uid());
create policy "Users can update own patients" on public.patients
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Users can delete own patients" on public.patients
  for delete to authenticated using (user_id = auth.uid());

-- Scans: a new scan starts as 'uploaded', in the user's own folder, for the user's own patient.
create policy "Users can select own scans" on public.scans
  for select to authenticated using (user_id = auth.uid());
create policy "Users can insert own scans" on public.scans
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and status = 'uploaded'
    and split_part(image_path, '/', 1) = (select auth.uid())::text
    and position('..' in image_path) = 0
    and (patient_id is null or exists (
      select 1 from public.patients p where p.id = scans.patient_id and p.user_id = (select auth.uid())))
  );
create policy "Users can update own scans" on public.scans
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and status in ('uploaded', 'failed')
    and split_part(image_path, '/', 1) = (select auth.uid())::text
    and position('..' in image_path) = 0
    and (patient_id is null or exists (
      select 1 from public.patients p where p.id = scans.patient_id and p.user_id = (select auth.uid())))
  );
create policy "Users can delete own scans" on public.scans
  for delete to authenticated using (user_id = auth.uid());

create policy "Users can view own analysis results" on public.analysis_results
  for select to authenticated using (scan_id in (select id from public.scans where user_id = auth.uid()));

create policy "read own detections" on public.detections
  for select using (user_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 7. INDEXES
-- -----------------------------------------------------------------------------
-- (listed with their tables above)
