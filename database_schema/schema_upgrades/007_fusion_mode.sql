-- 007: Fusion AI analysis mode.
--
-- Adds analysis_mode = 'fusion' (fracture boxes labelled by Fusion AI, using bone age and sex)
-- and stores the Fusion class of each box in analysis_results.fusion_classes.
-- Run after 005. Not applied automatically: run it in the Supabase SQL editor.

alter table public.scans drop constraint if exists scans_analysis_mode_check;
alter table public.scans add constraint scans_analysis_mode_check
  check (analysis_mode in ('fracture', 'bone_age', 'both', 'fusion'));

alter table public.analysis_results drop constraint if exists analysis_results_analysis_mode_check;
alter table public.analysis_results add constraint analysis_results_analysis_mode_check
  check (analysis_mode in ('fracture', 'bone_age', 'both', 'fusion'));

alter table public.analysis_results add column if not exists fusion_classes jsonb;

comment on column public.analysis_results.fusion_classes is
  'Fusion AI class per fracture box (physeal, metaphyseal, shaft), in the same order as detections. null unless analysis_mode = fusion.';
