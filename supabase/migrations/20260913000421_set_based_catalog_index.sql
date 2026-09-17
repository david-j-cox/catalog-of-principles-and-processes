-- Compute current-version review summaries once for the complete index.
begin;
create or replace function public.catalog_index() returns jsonb
language sql stable security definer set search_path = '' as $$
  with review_summary as (
    select article_id,version,
      jsonb_agg(id order by id) filter (where outcome='agree') ids,
      count(distinct user_id) filter (where outcome='agree') n,
      bool_or(outcome<>'agree') needs_human
    from catalog_private.reviews group by article_id,version
  )
  select coalesce(jsonb_agg(
    catalog_private.public_content(a.data,true) || jsonb_build_object(
      'id',a.id,'_version',a.version,'signoffs',coalesce(r.ids,'[]'::jsonb),
      'reviewed',coalesce(r.n,0)>=3,'legacy_review_count',a.legacy_review_count,
      'ai-reviewed',coalesce(a.data->'ai-reviewed','false'::jsonb),
      'ai-signoffs',coalesce(a.data->'ai-signoffs','0'::jsonb),
      'needs-human',coalesce((a.legacy_provenance->>'needs-human')::boolean,false)
        or coalesce(r.needs_human,false))
    order by a.created_at,a.id),'[]'::jsonb)
  from catalog_private.articles a
  left join review_summary r on r.article_id=a.id and r.version=a.version
  where not a.excluded;
$$;
commit;
