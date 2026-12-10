-- Count last year's class reviews (articles.legacy_review_count, one unattributed human
-- review per article, 651 articles) in the public review-map counts. Approved by David
-- on 2026-12-10. The class reviews' individual raters are not recorded.
begin;
create or replace function public.review_map_reviewers() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(article_id,reviewers),'{}'::jsonb) from
 (select article_id,sum(n)::int reviewers from (
   select ci.article_id,count(distinct va.user_id) n from catalog_private.validation_assessments va
   join catalog_private.validation_tasks vt on vt.id=va.task_id
   join catalog_private.coding_items ci on ci.binding_key=vt.binding_key
   group by ci.article_id
   union all
   select a.id,a.legacy_review_count from catalog_private.articles a where a.legacy_review_count>0 and not a.excluded
 ) x group by article_id) r
$$;
-- Articles whose count includes a class review, so the page can label it.
create function public.review_map_class_reviews() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(a.id order by a.id),'[]'::jsonb) from catalog_private.articles a where a.legacy_review_count>0 and not a.excluded
$$;
revoke all on function public.review_map_class_reviews() from public;
grant execute on function public.review_map_class_reviews() to anon,authenticated;
commit;
