-- 012: admin feedback on AI results. An admin marks a scan's fracture finding right or wrong
-- on the admin website; the AI model pages count the answers.
--
-- One row per scan (the latest review wins). The AI's answer at review time is copied into the
-- row, so the numbers stay true if a scan is ever analysed again.
-- Only the analysis server (service role) reads and writes this table, from the admin API:
-- RLS is on with no policies, and the app's roles get no privileges.
--
-- New table only (expand only): nothing existing is changed. Safe to run more than once.
-- Rollback: drop table public.scan_feedback;

create table if not exists public.scan_feedback (
  scan_id uuid primary key references public.scans (id) on delete cascade,
  -- correct:     the AI's answer was right
  -- false_alarm: the AI suggested a fracture, and there is none
  -- missed:      the AI suggested no fracture, and there is one
  -- wrong_place: there is a fracture, but the AI's boxes are not on it
  verdict text not null check (verdict in ('correct', 'false_alarm', 'missed', 'wrong_place')),
  -- Fusion AI scans: was the suggested fracture type right? Null when not checked.
  type_correct boolean,
  note text check (note is null or char_length(note) <= 500),
  ai_fracture_detected boolean,
  ai_confidence real,
  ai_fracture_type text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz not null default now()
);

comment on table public.scan_feedback is
  'Admin review of a scan''s AI fracture finding (right/wrong). Written only by the analysis server admin API.';

alter table public.scan_feedback enable row level security;
revoke all on public.scan_feedback from anon, authenticated;

create index if not exists scan_feedback_reviewed_at_idx on public.scan_feedback (reviewed_at desc);
