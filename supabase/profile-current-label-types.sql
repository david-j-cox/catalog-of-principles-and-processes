-- Contributor profiles count label types as currently defined (David, 2026-12-16): a term
-- moved to Equipment or Apparatus (e.g. Radial-Arm Maze) no longer appears under
-- "Processes reviewed most". Same signature, grants and output shape; read-only.
begin;
create or replace function catalog_private.contributor_profile_data(u uuid) returns jsonb language sql stable set search_path='' as $$
 with mine as (
  select va.outcome,va.assessment,va.created_at,ci.article_id
  from catalog_private.validation_assessments va
  join catalog_private.validation_tasks vt on vt.id=va.task_id
  join catalog_private.coding_items ci on ci.binding_key=vt.binding_key
  where va.user_id=u),
 labels as (
  select l->>'term' term,catalog_private.current_kind(l->>'term',l->>'kind') kind
  from mine,jsonb_array_elements(case when jsonb_typeof(mine.assessment->'labels')='array' then mine.assessment->'labels' else '[]'::jsonb end) l
  where mine.outcome<>'insufficient'),
 sets as (
  select ci.article_id,va.user_id,(select jsonb_agg(l->>'term' order by l->>'term') from jsonb_array_elements(va.assessment->'labels') l) label_set
  from catalog_private.validation_assessments va
  join catalog_private.validation_tasks vt on vt.id=va.task_id
  join catalog_private.coding_items ci on ci.binding_key=vt.binding_key
  join catalog_private.articles a on a.id=ci.article_id and not a.excluded
  where va.outcome<>'insufficient' and jsonb_array_length(va.assessment->'labels')>0
   and ci.article_id in (select article_id from mine)),
 grade as (
  select distinct s.article_id from sets s
  where s.user_id=u and (select count(distinct o.user_id) from sets o where o.article_id=s.article_id and o.label_set=s.label_set)>=2)
 select jsonb_build_object(
  'reviews',jsonb_build_object('completed',(select count(*) from mine),
   'confirmed',(select count(*) from mine where outcome='confirmed'),
   'changed',(select count(*) from mine where outcome='changed'),
   'insufficient',(select count(*) from mine where outcome='insufficient'),
   'articles',(select count(distinct article_id) from mine)),
  'research_grade',(select count(*) from grade),
  'first_review',(select to_char(min(created_at) at time zone 'UTC','YYYY-MM') from mine),
  'label_types',coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from labels group by kind) k),'{}'::jsonb),
  'top_processes',coalesce((select jsonb_agg(jsonb_build_object('term',term,'count',n) order by n desc,term) from
    (select term,count(*) n from labels where kind='process' group by term order by n desc,term limit 10) t),'[]'::jsonb),
  'top_principles',coalesce((select jsonb_agg(jsonb_build_object('term',term,'count',n) order by n desc,term) from
    (select term,count(*) n from labels where kind='principle' group by term order by n desc,term limit 10) t),'[]'::jsonb),
  'accepted',jsonb_build_object(
   'corrections',(select count(*) from catalog_private.proposals where user_id=u and status='accepted'),
   'terms',(select count(*) from catalog_private.term_proposals where user_id=u and status='accepted'),
   'definitions',(select count(*) from catalog_private.contributed_definitions where user_id=u and status='accepted')))
$$;
commit;
