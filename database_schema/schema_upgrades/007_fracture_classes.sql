-- 007: one fracture-type list everywhere: physeal, metaphyseal, shaft.
-- Not applied yet. Apply only after approval. Current live data has no fracture types
-- (detections is empty; analysis_results.fracture_type is null on all 17 rows).
begin;
alter table public.detections drop constraint if exists detections_fracture_type_check;
alter table public.detections add constraint detections_fracture_type_check
  check (fracture_type is null or fracture_type in ('physeal', 'metaphyseal', 'shaft'));
alter table public.analysis_results drop constraint if exists analysis_results_fracture_type_check;
alter table public.analysis_results add constraint analysis_results_fracture_type_check
  check (fracture_type is null or fracture_type in ('physeal', 'metaphyseal', 'shaft'));
commit;
