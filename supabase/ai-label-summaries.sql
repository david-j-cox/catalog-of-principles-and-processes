-- Public AI label summaries (terms and types only; no quoted article text) and live
-- review-map counts. Approved by David on 2026-12-10 for public display as AI suggestions.
begin;
create table catalog_private.ai_label_summaries (
 article_id uuid not null references catalog_private.articles(id),
 pass text not null check(pass in ('A','B')),
 labels jsonb not null check(jsonb_typeof(labels)='array' and jsonb_array_length(labels)<=200),
 article_kind text check(article_kind is null or article_kind in ('empirical','simulation','mixed','review','biographical','other','undetermined')),
 review_hash text not null check(review_hash ~ '^[0-9a-f]{64}$'),
 imported_at timestamptz not null default clock_timestamp(),
 primary key(article_id,pass)
);
alter table catalog_private.ai_label_summaries enable row level security;
revoke all on catalog_private.ai_label_summaries from public,anon,authenticated;

-- Articles with both AI passes recorded. Stable list; clients load it once per visit.
create function public.review_map_ai() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(s.article_id order by s.article_id),'[]'::jsonb) from
 (select article_id from catalog_private.ai_label_summaries group by article_id having count(*)=2) s
 join catalog_private.articles a on a.id=s.article_id and not a.excluded
$$;

-- People who saved a review of each article (any outcome). Small; clients poll it.
create function public.review_map_reviewers() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(article_id,reviewers),'{}'::jsonb) from
 (select ci.article_id,count(distinct va.user_id) reviewers from catalog_private.validation_assessments va
  join catalog_private.validation_tasks vt on vt.id=va.task_id
  join catalog_private.coding_items ci on ci.binding_key=vt.binding_key
  group by ci.article_id) r
$$;

-- AI A and B label suggestions for one article (terms and types only).
create function public.article_ai_labels(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when count(*)=0 then null else jsonb_object_agg(s.pass,jsonb_build_object('labels',s.labels,'article_kind',s.article_kind)) end
 from catalog_private.ai_label_summaries s join catalog_private.articles a on a.id=s.article_id and not a.excluded
 where s.article_id=p_id
$$;

revoke all on function public.review_map_ai(),public.review_map_reviewers(),public.article_ai_labels(uuid) from public;
grant execute on function public.review_map_ai(),public.review_map_reviewers(),public.article_ai_labels(uuid) to anon,authenticated;
commit;
