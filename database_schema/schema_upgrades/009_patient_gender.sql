-- 009: patients gets a "gender" column next to the old "sex" column (expand step).
--
-- Why both: builds of the mobile app from before the rename read and write
-- patients.sex directly through Supabase, so that column must keep working.
-- The new server and the new app use patients.gender. A trigger keeps the two
-- columns equal in both directions, whichever one a client writes.
--
-- Values stay 'M' or 'F'. Nothing is defaulted: a row with neither value is refused.
-- Safe to run more than once. Run in the Supabase SQL editor before the new
-- server and app are deployed, and never merge to main before this has run.
--
-- Later (only when no build that uses "sex" is left in use): drop the trigger,
-- the function and the sex column, in a separate migration.

alter table public.patients add column if not exists gender text;

-- Copy existing values across (sex is NOT NULL and checked to M/F, so every row gets one).
update public.patients set gender = sex where gender is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'patients_gender_check') then
    alter table public.patients add constraint patients_gender_check
      check (gender in ('M', 'F'));
  end if;
end $$;

alter table public.patients alter column gender set not null;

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

comment on column public.patients.gender is 'M = male, F = female. Kept equal to sex by trigger patients_sync_gender_sex until sex is dropped.';

notify pgrst, 'reload schema';
