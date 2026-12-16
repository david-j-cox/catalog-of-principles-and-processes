-- Human reviews on the catalog article page (David, 2026-12-16), in the spirit of the
-- iNaturalist identification list: each saved review of an article with the reviewer's
-- display name (only if they opted into public credit; otherwise null, shown as
-- "Community reviewer"), the month it was saved, the outcome, and the labels saved, with
-- the labels added to or removed from the AI pass the reviewer started from. Reviewer
-- notes, emails, user ids and request ids are never returned.
-- Label types are shown as currently defined (vocabulary updates applied), so a term moved
-- to Equipment or Apparatus is shown there for AI and human labels alike.
-- Research Grade follows review_map_research_grade: two or more people saved identical
-- label sets (terms only); "can't assess" and empty reviews do not count.
-- Visibility (David, 2026-12-16, option B): anonymous visitors see every review; a
-- signed-in person sees an article's individual reviews once they have reviewed it
-- themselves, so reviews stay independent. Counts and Research Grade status are always
-- shown.
begin;
create function catalog_private.current_kind(p_term text,p_kind text) returns text language sql stable set search_path='' as $$
 select coalesce((select u.kind from catalog_private.vocabulary_updates u where u.term=p_term),nullif(p_kind,''),'other')
$$;

create function catalog_private.article_review_record(p_id uuid) returns jsonb language sql stable set search_path='' as $$
 with art as (select a.id,coalesce(a.legacy_review_count,0) legacy from catalog_private.articles a where a.id=p_id and not a.excluded),
 ai as (
  select s.pass,s.article_kind,
   coalesce((select jsonb_agg(jsonb_build_object('term',l->>'term','kind',catalog_private.current_kind(l->>'term',l->>'kind')) order by l->>'term')
    from jsonb_array_elements(s.labels) l),'[]'::jsonb) labels
  from catalog_private.ai_label_summaries s join art on art.id=s.article_id),
 rv as (
  select va.user_id,va.outcome,va.created_at,va.base_pass,
   case when va.outcome='insufficient' then '[]'::jsonb else
    coalesce((select jsonb_agg(jsonb_build_object('term',l->>'term','kind',catalog_private.current_kind(l->>'term',l->>'kind')) order by l->>'term')
     from jsonb_array_elements(case when jsonb_typeof(va.assessment->'labels')='array' then va.assessment->'labels' else '[]'::jsonb end) l),'[]'::jsonb) end labels,
   (select jsonb_agg(l->>'term' order by l->>'term') from jsonb_array_elements(case when jsonb_typeof(va.assessment->'labels')='array' then va.assessment->'labels' else '[]'::jsonb end) l) label_set
  from catalog_private.validation_assessments va
  join catalog_private.validation_tasks vt on vt.id=va.task_id
  join catalog_private.coding_items ci on ci.binding_key=vt.binding_key
  join art on art.id=ci.article_id),
 agreeing as (
  select label_set from rv where outcome<>'insufficient' and jsonb_array_length(labels)>0
  group by label_set having count(distinct user_id)>=2),
 best as (select r.label_set,(select labels from rv x where x.label_set=r.label_set limit 1) labels
  from rv r join agreeing g on g.label_set=r.label_set group by r.label_set order by count(distinct r.user_id) desc,r.label_set limit 1)
 select jsonb_build_object(
  'article_id',art.id,
  'class_reviews',art.legacy,
  'count',(select count(*) from rv),
  'reviewers',(select count(distinct user_id) from rv),
  'research_grade',exists(select 1 from agreeing),
  'agreed_labels',(select labels from best),
  'ai',coalesce((select jsonb_object_agg(pass,jsonb_build_object('labels',labels,'article_kind',article_kind)) from ai),'{}'::jsonb),
  'reviews',coalesce((select jsonb_agg(jsonb_build_object(
     'reviewer',(select case when p.public_credit and btrim(p.display_name)<>'' then p.display_name end from catalog_private.profiles p where p.user_id=rv.user_id),
     'public_id',(select case when p.public_credit and btrim(p.display_name)<>'' then p.public_id end from catalog_private.profiles p where p.user_id=rv.user_id),
     'month',to_char(rv.created_at at time zone 'UTC','YYYY-MM'),
     'outcome',rv.outcome,
     'labels',rv.labels,
     'added',case when rv.outcome='insufficient' then '[]'::jsonb else coalesce((select jsonb_agg(t order by t) from jsonb_array_elements_text(coalesce(rv.label_set,'[]'::jsonb)) t
        where not exists(select 1 from ai,jsonb_array_elements(ai.labels) l where ai.pass=rv.base_pass and l->>'term'=t)),'[]'::jsonb) end,
     'removed',case when rv.outcome='insufficient' then '[]'::jsonb else coalesce((select jsonb_agg(l->>'term' order by l->>'term') from ai,jsonb_array_elements(ai.labels) l
        where ai.pass=rv.base_pass and not coalesce(rv.label_set,'[]'::jsonb) ? (l->>'term')),'[]'::jsonb) end,
     'agrees',rv.outcome<>'insufficient' and exists(select 1 from agreeing g where g.label_set=rv.label_set))
    order by rv.created_at) from rv),'[]'::jsonb))
 from art
$$;
revoke all on function catalog_private.current_kind(text,text),catalog_private.article_review_record(uuid) from public,anon,authenticated;

-- Anonymous visitors: every review.
create function public.article_reviews(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select catalog_private.article_review_record(p_id)
$$;

-- Signed-in people: individual reviews only after they have reviewed this article.
create function public.article_reviews_for_me(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();r jsonb;mine boolean;
begin
 r:=catalog_private.article_review_record(p_id);
 if r is null then return null;end if;
 select exists(select 1 from catalog_private.validation_assessments va join catalog_private.validation_tasks vt on vt.id=va.task_id
  join catalog_private.coding_items ci on ci.binding_key=vt.binding_key where va.user_id=u and ci.article_id=p_id) into mine;
 if mine then return r||jsonb_build_object('reviewed_by_me',true,'hidden',false);end if;
 return r||jsonb_build_object('reviews','[]'::jsonb,'agreed_labels',null,'reviewed_by_me',false,'hidden',(r->>'count')::int>0);
end $$;

revoke all on function public.article_reviews(uuid),public.article_reviews_for_me(uuid) from public,anon,authenticated;
grant execute on function public.article_reviews(uuid) to anon,authenticated;
grant execute on function public.article_reviews_for_me(uuid) to authenticated;
commit;
