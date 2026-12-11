-- Research Grade (David, 2026-12-11): an article is Research Grade when two or more
-- people saved reviews whose label sets are identical (all labels agree). Compares
-- label terms only; excludes "can't assess" decisions and reviews with no labels.
-- Last year's class reviews have no per-rater labels and cannot take part.
begin;
create function public.review_map_research_grade() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(distinct article_id order by article_id),'[]'::jsonb) from (
  select ci.article_id,
   (select jsonb_agg(l->>'term' order by l->>'term') from jsonb_array_elements(va.assessment->'labels') l) label_set
  from catalog_private.validation_assessments va
  join catalog_private.validation_tasks vt on vt.id=va.task_id
  join catalog_private.coding_items ci on ci.binding_key=vt.binding_key
  join catalog_private.articles a on a.id=ci.article_id and not a.excluded
  where va.outcome<>'insufficient' and jsonb_array_length(va.assessment->'labels')>0
  group by ci.article_id,label_set
  having count(distinct va.user_id)>=2
 ) s
$$;
revoke all on function public.review_map_research_grade() from public;
grant execute on function public.review_map_research_grade() to anon,authenticated;
commit;
