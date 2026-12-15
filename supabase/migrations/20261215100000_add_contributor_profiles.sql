-- Contributor profiles (David, 2026-12-15), in the spirit of iNaturalist profiles: total
-- reviews, the principles and processes a person has reviewed most, and how many
-- Research Grade articles their reviews helped make. Read-only summaries of saved
-- records; nothing is written.
-- Private view: the signed-in person's own profile. Public view: only for people who
-- opted into public credit with a display name, looked up by their public id (the id
-- the Contributors table already shows). No email, user id or article-level detail
-- is returned in either view.
-- Research Grade uses the same rule as review_map_research_grade: two or more people
-- saved identical label sets (terms only) for a non-excluded article; "can't assess"
-- decisions and reviews without labels do not count.
begin;
create function catalog_private.contributor_profile_data(u uuid) returns jsonb language sql stable set search_path='' as $$
 with mine as (
  select va.outcome,va.assessment,va.created_at,ci.article_id
  from catalog_private.validation_assessments va
  join catalog_private.validation_tasks vt on vt.id=va.task_id
  join catalog_private.coding_items ci on ci.binding_key=vt.binding_key
  where va.user_id=u),
 labels as (
  select l->>'term' term,coalesce(nullif(l->>'kind',''),'other') kind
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
revoke all on function catalog_private.contributor_profile_data(uuid) from public,anon,authenticated;

create function public.my_contributor_profile() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();p catalog_private.profiles;
begin
 select * into p from catalog_private.profiles where user_id=u;
 return catalog_private.contributor_profile_data(u)||jsonb_build_object('display_name',coalesce(p.display_name,''),'public_credit',coalesce(p.public_credit,false),
  'public_id',case when p.public_credit and btrim(p.display_name)<>'' then p.public_id end);
end $$;

create function public.contributor_profile(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select catalog_private.contributor_profile_data(p.user_id)||jsonb_build_object('display_name',p.display_name,'public_id',p.public_id)
 from catalog_private.profiles p where p.public_id=p_id and p.public_credit and btrim(p.display_name)<>''
$$;

revoke all on function public.my_contributor_profile(),public.contributor_profile(uuid) from public,anon,authenticated;
grant execute on function public.my_contributor_profile() to authenticated;
grant execute on function public.contributor_profile(uuid) to anon,authenticated;
commit;
