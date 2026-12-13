-- Accept the evidence-tier field in catalog imports (David, 2026-12-13). Since Sept 17 the
-- catalog file records, per article, what the AI first pass was based on: full_text,
-- verified_abstract or stored_abstract (title_only and unavailable also allowed). The import
-- rejected it as an unknown field. It is stored with the other public AI-review fields.
-- Same signature and privileges; existing articles are untouched.
begin;
create or replace function catalog_private.seed_catalog(p_records jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare rec jsonb; content jsonb; legacy jsonb; approved jsonb; k text; v jsonb;
  target uuid; hidden boolean; count_legacy integer; inserted integer := 0; skipped integer := 0;
  prior catalog_private.articles;
begin
  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    raise exception 'Seed input must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_records) > 20000 or octet_length(p_records::text) > 134217728 then
    raise exception 'Seed batch exceeds 20000 records / 128 MiB' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(734820610219::bigint);
  for rec in select value from jsonb_array_elements(p_records) loop
    if jsonb_typeof(rec) <> 'object' or octet_length(rec::text) > 524288
      or jsonb_typeof(rec->'id') is distinct from 'string' then
      raise exception 'Each seed record requires a UUID id and must be at most 512 KiB' using errcode = '22023';
    end if;
    target := (rec->>'id')::uuid;
    select coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) into content
      from jsonb_each(rec) e where e.key = any(catalog_private.editable_fields());
    perform catalog_private.validate_patch(content,true);
    legacy := '{}'; approved := content;
    for k, v in select key, value from jsonb_each(rec) loop
      if k = 'id' or k = any(catalog_private.editable_fields()) then continue; end if;
      if k in ('signoffs','correctors') then
        if jsonb_typeof(v) <> 'array' then raise exception 'Invalid legacy %', k using errcode = '22023'; end if;
        if jsonb_array_length(v) > 1000 or exists(select 1 from jsonb_array_elements(v) e
          where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 500) then
          raise exception 'Invalid legacy % entries', k using errcode = '22023';
        end if;
      elsif k in ('reviewed','needs-human','ai-reviewed') then
        if jsonb_typeof(v) <> 'boolean' then raise exception 'Invalid boolean %', k using errcode = '22023'; end if;
      elsif k = 'ai-signoffs' then
        if jsonb_typeof(v) <> 'number' or v::text !~ '^[0-9]{1,6}$' then
          raise exception 'Invalid ai-signoffs count' using errcode = '22023';
        end if;
      elsif k in ('topics','unmapped') then
        if jsonb_typeof(v) <> 'array' then raise exception 'Invalid %', k using errcode = '22023'; end if;
        if jsonb_array_length(v) > 200 or exists(select 1 from jsonb_array_elements(v) e
          where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 500) then
          raise exception 'Invalid % entries', k using errcode = '22023';
        end if;
      elsif k in ('doi','equation-provenance','contributor') then
        if jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 2000 then
          raise exception 'Invalid %', k using errcode = '22023';
        end if;
      elsif k = 'review-history' then
        if jsonb_typeof(v) <> 'array' then raise exception 'Invalid review-history' using errcode = '22023'; end if;
      elsif k in ('source','provenance','ai-provenance','ai-review-history','source-provenance') then
        if jsonb_typeof(v) not in ('object','array','string') then
          raise exception 'Invalid public source provenance %',k using errcode = '22023';
        end if;
      elsif k = 'evidence-tier' then
        if jsonb_typeof(v) <> 'string' or v #>> '{}' not in ('full_text','verified_abstract','stored_abstract','title_only','unavailable') then
          raise exception 'Invalid evidence-tier' using errcode = '22023';
        end if;
      elsif k = 'excluded' then
        if jsonb_typeof(v) not in ('boolean','string','null') then
          raise exception 'Invalid excluded marker' using errcode = '22023';
        end if;
      else
        raise exception 'Unknown import field: %', k using errcode = '22023';
      end if;
      if k in ('ai-reviewed','ai-signoffs','evidence-tier','topics','unmapped','doi','equation-provenance',
        'source','provenance','ai-provenance','ai-review-history','source-provenance') then
        approved := approved || jsonb_build_object(k,v);
      else
        legacy := legacy || jsonb_build_object(k,v);
      end if;
    end loop;
    hidden := case jsonb_typeof(rec->'excluded')
      when 'boolean' then (rec->>'excluded')::boolean
      when 'string' then rec->>'excluded' <> '' else false end;
    count_legacy := jsonb_array_length(coalesce(legacy->'signoffs','[]'));
    insert into catalog_private.articles(id,data,legacy_provenance,legacy_review_count,excluded)
      values (target,approved,legacy,count_legacy,hidden) on conflict (id) do nothing;
    if found then
      insert into catalog_private.revisions(article_id,version,data,kind,changed_fields)
        values (target,1,approved,'import',array(select jsonb_object_keys(approved) order by 1));
      inserted := inserted + 1;
    else
      select * into prior from catalog_private.articles where id = target for update;
      if prior.version <> 1 or prior.data is distinct from approved or prior.legacy_provenance is distinct from legacy
        or prior.excluded <> hidden or prior.legacy_review_count <> count_legacy then
        raise exception 'Import conflicts with existing article %; imports never overwrite', target using errcode = '23505';
      end if;
      skipped := skipped + 1;
    end if;
  end loop;
  return jsonb_build_object('inserted',inserted,'skipped',skipped);
end;
$$;
revoke all on function catalog_private.seed_catalog(jsonb) from public,anon,authenticated;
commit;
