-- Apply as the trusted database owner. Client roles get RPC access only.
begin;

create schema catalog_private;
revoke all on schema catalog_private from public, anon, authenticated;
alter default privileges in schema catalog_private revoke all on tables from public, anon, authenticated;
alter default privileges in schema catalog_private revoke all on sequences from public, anon, authenticated;
alter default privileges in schema catalog_private revoke execute on functions from public, anon, authenticated;

create function catalog_private.editable_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['title','authors','url','journal','year','volume','issue','pages',
    'abstract','process','processes','principles','static-equation',
    'static-equation-definitions','recursive-equation','recursive-equation-definitions'];
$$;

create function catalog_private.valid_http_url(p_value text) returns boolean
language sql immutable set search_path = '' as $$
  select p_value is not null and length(p_value) between 8 and 2048
    and p_value ~* '^https?://[^/?#[:space:]@\\]+([/?#][^[:space:]\\]*)?$'
    and p_value !~ '[[:cntrl:]]';
$$;

create function catalog_private.validate_patch(p_patch jsonb, p_complete boolean)
returns void language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; t text; lim integer;
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or octet_length(p_patch::text) > 262144 then
    raise exception 'Patch must be an object of at most 262144 bytes' using errcode = '22023';
  end if;
  for k, v in select key, value from jsonb_each(p_patch) loop
    if not (k = any(catalog_private.editable_fields())) then
      raise exception 'Field is not editable: %', k using errcode = '22023';
    end if;
    t := jsonb_typeof(v);
    if k = any(array['authors','process','processes','principles']) then
      if t <> 'array' then
        raise exception '% must be an array', k using errcode = '22023';
      end if;
      if jsonb_array_length(v) > 200 or exists (
        select 1 from jsonb_array_elements(v) x
        where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 500
          or (k <> 'authors' and btrim(x #>> '{}') = '')
      ) then
        raise exception '% has invalid array entries', k using errcode = '22023';
      end if;
    elsif k = 'year' then
      if t <> 'number' or v::text !~ '^[0-9]{1,4}$' then
        raise exception 'year must be an integer from 1 to 9999' using errcode = '22023';
      end if;
      if (v::text)::integer < 1 then
        raise exception 'year must be positive' using errcode = '22023';
      end if;
    elsif k = any(array['volume','issue']) then
      if t not in ('string','number','null') or length(v #>> '{}') > 100 then
        raise exception '% must be a short string, number, or null', k using errcode = '22023';
      end if;
      if t = 'number' and v::text !~ '^[0-9]{1,6}$' then
        raise exception '% must be a nonnegative integer', k using errcode = '22023';
      end if;
    else
      lim := case when k = 'abstract' then 100000
                  when k like '%equation%' then 50000
                  when k = 'title' then 2000
                  when k = 'url' then 2048 else 500 end;
      if t <> 'string' or length(v #>> '{}') > lim then
        raise exception '% must be a string of at most % characters', k, lim using errcode = '22023';
      end if;
      if k in ('title','journal') and btrim(v #>> '{}') = '' then
        raise exception '% must not be blank', k using errcode = '22023';
      end if;
      if k = 'url' and v #>> '{}' <> '' and not catalog_private.valid_http_url(v #>> '{}') then
        raise exception 'url must use http(s)' using errcode = '22023';
      end if;
    end if;
  end loop;
  if p_complete and not (p_patch ?& array['title','authors','year','journal','url']) then
    raise exception 'New/imported articles require title, authors, year, journal, url' using errcode = '22023';
  end if;
end;
$$;

create function catalog_private.validate_evidence(p_evidence jsonb, p_kind text, p_outcome text)
returns void language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb;
begin
  if p_evidence is null or jsonb_typeof(p_evidence) <> 'object'
    or octet_length(p_evidence::text) > 24000 then
    raise exception 'Evidence must be an object of at most 24000 bytes' using errcode = '22023';
  end if;
  if not (p_evidence ?& array['basis','locator','source_url','rationale']) then
    raise exception 'Evidence requires basis, locator, source_url, rationale' using errcode = '22023';
  end if;
  for k, v in select key, value from jsonb_each(p_evidence) loop
    if k not in ('basis','locator','source_url','rationale') or jsonb_typeof(v) <> 'string'
      or length(v #>> '{}') > (case k when 'rationale' then 10000 when 'locator' then 2000 when 'source_url' then 2048 else 20 end) then
      raise exception 'Invalid evidence field: %', k using errcode = '22023';
    end if;
  end loop;
  if p_evidence->>'basis' not in ('full_text','abstract','metadata','not_accessed')
    or not catalog_private.valid_http_url(p_evidence->>'source_url')
    or btrim(p_evidence->>'rationale') = '' then
    raise exception 'Evidence requires a valid basis, http(s) source_url, and rationale' using errcode = '22023';
  end if;
  if p_kind = 'review' and p_outcome = 'agree' and
    (p_evidence->>'basis' <> 'full_text' or btrim(p_evidence->>'locator') = '') then
    raise exception 'Agreement requires full_text evidence and a locator' using errcode = '22023';
  end if;
end;
$$;

create table catalog_private.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_id uuid not null unique default gen_random_uuid() check (public_id <> user_id),
  display_name text not null default '' check (length(display_name) <= 100),
  public_credit boolean not null default false,
  updated_at timestamptz not null default now()
);
create table catalog_private.moderators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  assigned_at timestamptz not null default now()
);
create table catalog_private.articles (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1 check (version >= 1),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  legacy_provenance jsonb not null default '{}' check (jsonb_typeof(legacy_provenance) = 'object'),
  legacy_review_count integer not null default 0 check (legacy_review_count >= 0),
  excluded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table catalog_private.proposals (
  id uuid primary key default gen_random_uuid(),
  -- Audit identities survive auth-account deletion; they never contain email/profile metadata.
  user_id uuid not null,
  request_id uuid not null,
  article_id uuid references catalog_private.articles(id),
  base_version integer,
  kind text not null check (kind in ('edit','review','new')),
  patch jsonb not null check (jsonb_typeof(patch) = 'object'),
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  outcome text,
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  accepted_article_id uuid references catalog_private.articles(id),
  moderator_note text,
  decided_by uuid,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (user_id, request_id),
  check ((kind = 'new' and article_id is null and base_version is null)
      or (kind in ('edit','review') and article_id is not null and base_version is not null and base_version >= 1)),
  check ((kind = 'review' and outcome is not null and outcome in ('agree','disagree','insufficient') and patch = '{}')
      or (kind in ('edit','new') and outcome is null and patch <> '{}')),
  check ((status = 'pending' and decided_by is null and decided_at is null and moderator_note is null and accepted_article_id is null)
      or (status <> 'pending' and decided_by is not null and decided_at is not null and decided_by <> user_id)),
  check (moderator_note is null or length(btrim(moderator_note)) between 10 and 4000)
);
-- Rejected reviews also reserve this identity/version slot. Retrying a request returns its receipt.
create unique index proposals_one_review on catalog_private.proposals(article_id, base_version, user_id) where kind = 'review';
create index proposals_pending on catalog_private.proposals(created_at, id) where status = 'pending';
create index proposals_user on catalog_private.proposals(user_id, created_at);
create index proposals_user_pending on catalog_private.proposals(user_id) where status = 'pending';

create table catalog_private.revisions (
  article_id uuid not null references catalog_private.articles(id),
  version integer not null check (version >= 1),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  kind text not null check (kind in ('import','new','edit')),
  changed_fields text[] not null,
  proposal_id uuid unique references catalog_private.proposals(id),
  created_at timestamptz not null default now(),
  primary key (article_id, version)
);
create table catalog_private.reviews (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null,
  version integer not null,
  user_id uuid not null,
  proposal_id uuid not null unique references catalog_private.proposals(id),
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  outcome text not null check (outcome in ('agree','disagree','insufficient')),
  created_at timestamptz not null default now(),
  foreign key (article_id, version) references catalog_private.revisions(article_id, version),
  unique (article_id, version, user_id)
);

create function catalog_private.immutable_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Approved history is immutable' using errcode = '55000';
end;
$$;
create trigger revisions_immutable before update or delete on catalog_private.revisions
for each row execute function catalog_private.immutable_row();
create trigger reviews_immutable before update or delete on catalog_private.reviews
for each row execute function catalog_private.immutable_row();

create function catalog_private.guard_proposal() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Proposals cannot be deleted' using errcode = '55000';
  end if;
  if old.status <> 'pending' or new.status = 'pending' or
    (to_jsonb(new) - array['status','accepted_article_id','moderator_note','decided_by','decided_at'])
    is distinct from
    (to_jsonb(old) - array['status','accepted_article_id','moderator_note','decided_by','decided_at']) then
    raise exception 'Proposal content and completed decisions are immutable' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger proposal_immutable before update or delete on catalog_private.proposals
for each row execute function catalog_private.guard_proposal();

create function catalog_private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null or not exists (select 1 from auth.users a where a.id = u and not coalesce(a.is_anonymous,false)) then
    raise exception 'Sign in with a nonanonymous account to continue' using errcode = '42501';
  end if;
  return u;
end;
$$;
create function catalog_private.require_moderator() returns uuid
language plpgsql stable set search_path = '' as $$
declare u uuid := catalog_private.require_user();
begin
  if not exists (select 1 from catalog_private.moderators m where m.user_id = u) then
    raise exception 'Moderator role required' using errcode = '42501';
  end if;
  return u;
end;
$$;

create function catalog_private.receipt(p catalog_private.proposals) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p.id,'status',p.status,
    'article_id',coalesce(p.accepted_article_id,p.article_id),'created_at',p.created_at);
$$;

create function public.submit_proposal(
  p_article_id uuid, p_base_version integer, p_kind text, p_patch jsonb,
  p_evidence jsonb, p_outcome text, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := catalog_private.require_user(); a catalog_private.articles;
  existing catalog_private.proposals; result catalog_private.proposals; quota_time timestamptz;
begin
  if p_request_id is null or p_kind is null or p_kind not in ('edit','review','new') then
    raise exception 'A request UUID and valid kind are required' using errcode = '22023';
  end if;
  perform catalog_private.validate_patch(p_patch, p_kind = 'new');
  perform catalog_private.validate_evidence(p_evidence, p_kind, p_outcome);
  if (p_kind = 'review' and (p_outcome is null or p_outcome not in ('agree','disagree','insufficient') or p_patch <> '{}'))
    or (p_kind <> 'review' and (p_outcome is not null or p_patch = '{}')) then
    raise exception 'Invalid patch/outcome for proposal kind' using errcode = '22023';
  end if;
  if (p_kind = 'new' and (p_article_id is not null or p_base_version is not null)) or
    (p_kind <> 'new' and (p_article_id is null or p_base_version is null or p_base_version < 1)) then
    raise exception 'Invalid article/base version for proposal kind' using errcode = '22023';
  end if;
  -- Serialize requests for this auth identity before looking up an idempotency key.
  insert into catalog_private.profiles(user_id) values (u) on conflict do nothing;
  perform 1 from catalog_private.profiles p where p.user_id = u for update;
  select * into existing from catalog_private.proposals p where p.user_id = u and p.request_id = p_request_id;
  if found then
    if row(existing.article_id,existing.base_version,existing.kind,existing.patch,existing.evidence,existing.outcome)
      is distinct from row(p_article_id,p_base_version,p_kind,p_patch,p_evidence,p_outcome) then
      raise exception 'Request ID was already used with different content' using errcode = '22023';
    end if;
    return catalog_private.receipt(existing);
  end if;
  -- Pilot quotas count stored proposals of every kind/status, not retries.
  -- The profile lock serializes concurrent submissions before either count.
  quota_time := clock_timestamp();
  if (select count(*) from (
    select 1 from catalog_private.proposals p
      where p.user_id = u and p.created_at >= quota_time - interval '1 hour' limit 30
  ) recent) >= 30 then
    raise exception 'Proposal limit reached: 30 new proposals per rolling hour' using errcode = 'P0429';
  end if;
  if (select count(*) from (
    select 1 from catalog_private.proposals p
      where p.user_id = u and p.status = 'pending' limit 100
  ) pending) >= 100 then
    raise exception 'Proposal limit reached: 100 pending proposals' using errcode = 'P0429';
  end if;
  if p_kind <> 'new' then
    select * into a from catalog_private.articles where id = p_article_id for update;
    if not found or a.excluded then
      raise exception 'Article is unavailable' using errcode = '22023';
    end if;
    if a.version <> p_base_version then
      raise exception 'Stale article version; reload before submitting' using errcode = '40001';
    end if;
    if p_kind = 'edit' and a.data || p_patch = a.data then
      raise exception 'There are no changes to submit' using errcode = '22023';
    end if;
    if p_kind = 'review' and (
      exists (select 1 from catalog_private.proposals p where p.article_id = a.id and p.base_version = a.version and p.user_id = u and p.kind = 'review')
      or exists (select 1 from catalog_private.reviews r where r.article_id = a.id and r.version = a.version and r.user_id = u)
    ) then
      raise exception 'You have already reviewed this article version' using errcode = '23505';
    end if;
  end if;
  insert into catalog_private.proposals(user_id,request_id,article_id,base_version,kind,patch,evidence,outcome,created_at)
    values (u,p_request_id,p_article_id,p_base_version,p_kind,p_patch,p_evidence,p_outcome,clock_timestamp()) returning * into result;
  return catalog_private.receipt(result);
end;
$$;

create function public.decide_proposal(p_id uuid, p_decision text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := catalog_private.require_moderator(); p catalog_private.proposals;
  a catalog_private.articles; new_data jsonb; fields text[]; target uuid;
begin
  if p_decision is null or p_decision not in ('accept','reject') or p_note is null
    or length(btrim(p_note)) < 10 or length(p_note) > 4000 then
    raise exception 'Decision requires accept/reject and a note of 10-4000 characters' using errcode = '22023';
  end if;
  select * into p from catalog_private.proposals where id = p_id for update;
  if not found then raise exception 'Proposal not found' using errcode = '22023'; end if;
  if p.user_id = u then raise exception 'You cannot moderate your own proposal' using errcode = '42501'; end if;
  if p.status <> 'pending' then
    if p.status = (case p_decision when 'accept' then 'accepted' else 'rejected' end)
      and p.moderator_note is not distinct from p_note then
      return catalog_private.receipt(p);
    end if;
    raise exception 'Proposal has already been decided' using errcode = '55000';
  end if;
  target := p.article_id;
  if p_decision = 'accept' then
    perform catalog_private.validate_patch(p.patch,p.kind = 'new');
    perform catalog_private.validate_evidence(p.evidence,p.kind,p.outcome);
    -- Serialize citation-changing acceptance and import so two new records cannot
    -- both pass the duplicate check before either has committed.
    if p.kind <> 'review' then perform pg_advisory_xact_lock(734820610219::bigint); end if;
    if p.kind <> 'new' then
      select * into a from catalog_private.articles where id = p.article_id for update;
      if not found or a.excluded then raise exception 'Article is unavailable' using errcode = '22023'; end if;
      if a.version <> p.base_version then
        raise exception 'Stale article version; proposal cannot be accepted' using errcode = '40001';
      end if;
    end if;
    if p.kind = 'review' then
      -- This independent unique constraint also protects acceptance from imported/corrupt queues.
      insert into catalog_private.reviews(article_id,version,user_id,proposal_id,evidence,outcome)
        values (a.id,a.version,p.user_id,p.id,p.evidence,p.outcome);
    else
      new_data := case p.kind when 'new' then p.patch else a.data || p.patch end;
      if p.kind = 'edit' and new_data = a.data then
        raise exception 'There are no changes to accept' using errcode = '22023';
      end if;
      select coalesce(array_agg(e.key order by e.key),array[]::text[]) into fields
        from jsonb_each(p.patch) e where p.kind = 'new' or a.data->e.key is distinct from e.value;
      if p.kind = 'new' then
        if exists (select 1 from catalog_private.articles other where
          (catalog_private.doi_identity(new_data) is not null
            and md5(catalog_private.doi_identity(other.data)) = md5(catalog_private.doi_identity(new_data))
            and catalog_private.doi_identity(other.data) = catalog_private.doi_identity(new_data))
          or (nullif(btrim(new_data->>'url'),'') is not null
            and md5(lower(rtrim(other.data->>'url','/'))) = md5(lower(rtrim(new_data->>'url','/')))
            and lower(rtrim(other.data->>'url','/')) = lower(rtrim(new_data->>'url','/')))
          or (md5(catalog_private.citation_identity(other.data)) = md5(catalog_private.citation_identity(new_data))
            and catalog_private.citation_identity(other.data) = catalog_private.citation_identity(new_data))
        ) then
          raise exception 'A matching DOI, URL, or title/year/journal already exists' using errcode = '23505';
        end if;
        insert into catalog_private.articles(data) values (new_data) returning * into a;
        target := a.id;
      else
        update catalog_private.articles set data = new_data, version = version + 1, updated_at = now()
          where id = a.id returning * into a;
      end if;
      insert into catalog_private.revisions(article_id,version,data,kind,changed_fields,proposal_id)
        values (a.id,a.version,a.data,p.kind,fields,p.id);
    end if;
  end if;
  update catalog_private.proposals set status = case p_decision when 'accept' then 'accepted' else 'rejected' end,
    accepted_article_id = case when p_decision = 'accept' then target end,
    moderator_note = p_note, decided_by = u, decided_at = now()
    where id = p.id returning * into p;
  return catalog_private.receipt(p);
end;
$$;

create function catalog_private.doi_identity(p_data jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(substring(lower(p_data->>'doi') from '(10[.][0-9]{4,9}/[^[:space:]?#]+)'),
    substring(lower(p_data->>'url') from '(10[.][0-9]{4,9}/[^[:space:]?#]+)'));
$$;
create function catalog_private.citation_identity(p_data jsonb) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(p_data->>'title'),'[[:space:]]+',' ','g')) || chr(31)
    || (p_data->>'year') || chr(31) || lower(regexp_replace(btrim(p_data->>'journal'),'[[:space:]]+',' ','g'));
$$;
-- Nonunique indexes retain legacy duplicates while making new-acceptance checks cheap.
create index articles_doi on catalog_private.articles(md5(catalog_private.doi_identity(data)));
create index articles_citation on catalog_private.articles(md5(catalog_private.citation_identity(data)));
create index articles_url on catalog_private.articles(md5(lower(rtrim(data->>'url','/'))));

create function catalog_private.legacy_processes(p_value jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(label order by source_order,part_order),'[]'::jsonb) from (
    select btrim(translate(part,'"''[]*','')) label,source_order,part_order
      from jsonb_array_elements_text(case jsonb_typeof(p_value)
        when 'array' then p_value when 'string' then jsonb_build_array(p_value) else '[]'::jsonb end)
        with ordinality as source(value,source_order)
      cross join lateral regexp_split_to_table(source.value,',') with ordinality as parts(part,part_order)
  ) labels where label <> '';
$$;

create function catalog_private.public_content(p_data jsonb, p_index boolean default false) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('volume',null,'issue',null,'pages','','process','[]'::jsonb,'principles','[]'::jsonb)
    || coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb)
    || jsonb_build_object('processes',coalesce(p_data->'processes',catalog_private.legacy_processes(p_data->'process')))
  from jsonb_each(p_data) e where e.key = any(case when p_index then
    array['title','authors','journal','year','volume','issue','pages','url','process','processes','principles']
    else catalog_private.editable_fields() || array['doi','topics','unmapped','equation-provenance',
      'ai-reviewed','ai-signoffs','source','provenance','ai-provenance','ai-review-history','source-provenance'] end);
$$;

create function catalog_private.public_article(p catalog_private.articles, p_index boolean)
returns jsonb language sql stable set search_path = '' as $$
  with signoff as (
    select coalesce(jsonb_agg(r.id order by r.id),'[]'::jsonb) ids, count(distinct r.user_id) n
    from catalog_private.reviews r where r.article_id = p.id and r.version = p.version and r.outcome = 'agree'
  )
  select catalog_private.public_content(p.data,p_index) || jsonb_build_object('id',p.id,'_version',p.version,'signoffs',signoff.ids,
    'reviewed',signoff.n >= 3,'legacy_review_count',p.legacy_review_count,
    'ai-reviewed',coalesce(p.data->'ai-reviewed','false'::jsonb),
    'ai-signoffs',coalesce(p.data->'ai-signoffs','0'::jsonb),'needs-human',
      coalesce((p.legacy_provenance->>'needs-human')::boolean,false) or exists (
        select 1 from catalog_private.reviews r where r.article_id=p.id and r.version=p.version and r.outcome <> 'agree'))
    || case when p_index then '{}'::jsonb else
      jsonb_build_object('legacy_signoffs',coalesce(p.legacy_provenance->'signoffs','[]'::jsonb),
        'legacy_reviewed',p.legacy_provenance->'reviewed') ||
      coalesce((select jsonb_object_agg(e.key,e.value) from jsonb_each(p.legacy_provenance) e
        where e.key in ('contributor','correctors','review-history')),'{}'::jsonb) end
  from signoff;
$$;

create function public.catalog_index() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(catalog_private.public_article(a,true) order by a.created_at,a.id),'[]'::jsonb)
  from catalog_private.articles a where not a.excluded;
$$;

create function public.catalog_article(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select catalog_private.public_article(a,false) || jsonb_build_object(
    'reviews',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,'version',r.version,'outcome',r.outcome,'evidence',r.evidence,
      'created_at',r.created_at,'current',r.version = a.version)
      || case when pr.public_credit then jsonb_build_object('display_name',pr.display_name) else '{}'::jsonb end
      order by r.created_at,r.id),'[]'::jsonb)
      from catalog_private.reviews r left join catalog_private.profiles pr on pr.user_id = r.user_id where r.article_id = a.id),
    'revisions',(select coalesce(jsonb_agg(jsonb_build_object(
      'version',v.version,'kind',v.kind,'changed_fields',v.changed_fields,'created_at',v.created_at,
      'data',catalog_private.public_content(v.data))
      || case when credit.public_credit then jsonb_build_object('display_name',credit.display_name) else '{}'::jsonb end
      order by v.version),'[]'::jsonb) from catalog_private.revisions v
      left join catalog_private.proposals contribution on contribution.id=v.proposal_id and contribution.status='accepted'
      left join catalog_private.profiles credit on credit.user_id=contribution.user_id
      where v.article_id = a.id),
    'corrections',(select coalesce(jsonb_agg(jsonb_build_object(
      'version',v.version,'changed_fields',v.changed_fields,'created_at',v.created_at)
      || case when credit.public_credit then jsonb_build_object('display_name',credit.display_name) else '{}'::jsonb end
      order by v.version),'[]'::jsonb) from catalog_private.revisions v
      join catalog_private.proposals contribution on contribution.id=v.proposal_id and contribution.status='accepted'
      left join catalog_private.profiles credit on credit.user_id=contribution.user_id
      where v.article_id=a.id and v.kind='edit'))
  from catalog_private.articles a where a.id = p_id and not a.excluded;
$$;

create function public.catalog_search(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if p_query is null or length(p_query) > 200 then
    raise exception 'Search query must be a string of at most 200 characters' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(a.id order by a.created_at,a.id),'[]'::jsonb) into result
    from catalog_private.articles a where not a.excluded and (
      p_query = '' or exists (
        select 1 from jsonb_each(a.data) e where
          e.key = any(catalog_private.editable_fields() || array['doi'])
          and exists (
            select 1 from jsonb_array_elements_text(
              case when jsonb_typeof(e.value) = 'array' then e.value else jsonb_build_array(e.value) end
            ) item where strpos(lower(item.value),lower(p_query)) > 0
          )
      )
    );
  return result;
end;
$$;

create function catalog_private.proposal_summary(p catalog_private.proposals) returns jsonb
language sql stable set search_path = '' as $$
  select catalog_private.receipt(p) || jsonb_build_object('kind',p.kind,'base_version',p.base_version,
    'patch',p.patch,'evidence',p.evidence,'outcome',p.outcome,'moderator_note',p.moderator_note,
    'decided_at',p.decided_at,'title',coalesce(p.patch->>'title',a.data->>'title'))
  from (select 1) anchor left join catalog_private.articles a on a.id = coalesce(p.accepted_article_id,p.article_id);
$$;

create function public.my_proposals() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := catalog_private.require_user(); result jsonb;
begin
  select coalesce(jsonb_agg(catalog_private.proposal_summary(p) order by p.created_at desc,p.id),'[]'::jsonb)
    into result from catalog_private.proposals p where p.user_id = u;
  return result;
end;
$$;
create function public.moderation_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := catalog_private.require_moderator(); result jsonb;
begin
  select coalesce(jsonb_agg(catalog_private.proposal_summary(p) || jsonb_build_object(
    'can_decide',p.user_id <> u,'current_version',a.version,
    'base_data',case when v.article_id is not null then catalog_private.public_content(v.data) end)
    order by p.created_at,p.id),'[]'::jsonb)
    into result from catalog_private.proposals p
    left join catalog_private.articles a on a.id=p.article_id
    left join catalog_private.revisions v on v.article_id=p.article_id and v.version=p.base_version
    where p.status = 'pending';
  return result;
end;
$$;

create function public.catalog_contributors() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(c) order by c.score desc,c.display_name,c.id),'[]'::jsonb) from (
    select pr.public_id id,pr.display_name,
      count(*) filter (where p.kind = 'edit') corrections,
      count(*) filter (where p.kind = 'review') reviews,
      count(*) filter (where p.kind = 'new') submissions,count(*) score
    from catalog_private.profiles pr join catalog_private.proposals p on p.user_id = pr.user_id
      and p.status = 'accepted'
    where pr.public_credit group by pr.user_id,pr.display_name
  ) c;
$$;

create function public.update_catalog_profile(p_display_name text, p_public_credit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := catalog_private.require_user();
begin
  if p_display_name is null or length(p_display_name) > 100 or p_display_name ~ '[[:cntrl:]]'
    or p_public_credit is null or (p_public_credit and btrim(p_display_name) = '') then
    raise exception 'Profile requires a name of at most 100 characters for public credit and a boolean opt-in' using errcode = '22023';
  end if;
  insert into catalog_private.profiles(user_id,display_name,public_credit) values (u,btrim(p_display_name),p_public_credit)
    on conflict (user_id) do update set display_name = excluded.display_name,public_credit = excluded.public_credit,updated_at = now();
  return jsonb_build_object('display_name',btrim(p_display_name),'public_credit',p_public_credit,
    'role',case when exists(select 1 from catalog_private.moderators m where m.user_id = u) then 'moderator' else 'contributor' end);
end;
$$;
create function public.catalog_session_profile() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := catalog_private.require_user(); result jsonb;
begin
  select jsonb_build_object('display_name',coalesce(p.display_name,''),'public_credit',coalesce(p.public_credit,false),
    'role',case when exists(select 1 from catalog_private.moderators m where m.user_id = u) then 'moderator' else 'contributor' end)
    into result from (select 1) anchor left join catalog_private.profiles p on p.user_id = u;
  return result;
end;
$$;

create function catalog_private.seed_catalog(p_records jsonb) returns jsonb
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
      elsif k = 'excluded' then
        if jsonb_typeof(v) not in ('boolean','string','null') then
          raise exception 'Invalid excluded marker' using errcode = '22023';
        end if;
      else
        raise exception 'Unknown import field: %', k using errcode = '22023';
      end if;
      if k in ('ai-reviewed','ai-signoffs','topics','unmapped','doi','equation-provenance',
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

alter table catalog_private.profiles enable row level security;
alter table catalog_private.moderators enable row level security;
alter table catalog_private.articles enable row level security;
alter table catalog_private.proposals enable row level security;
alter table catalog_private.revisions enable row level security;
alter table catalog_private.reviews enable row level security;
-- No client policies: definer RPCs enforce access and expose deliberate projections.
revoke all on all tables in schema catalog_private from public, anon, authenticated;
revoke all on all sequences in schema catalog_private from public, anon, authenticated;
revoke execute on all functions in schema catalog_private from public, anon, authenticated;
revoke all on function public.catalog_index(),public.catalog_article(uuid),public.catalog_contributors(),public.catalog_search(text),
  public.submit_proposal(uuid,integer,text,jsonb,jsonb,text,uuid),public.my_proposals(),public.moderation_queue(),
  public.decide_proposal(uuid,text,text),public.update_catalog_profile(text,boolean),public.catalog_session_profile()
  from public,anon,authenticated;
grant usage on schema public to anon,authenticated;
grant execute on function public.catalog_index(),public.catalog_article(uuid),public.catalog_contributors(),public.catalog_search(text) to anon,authenticated;
grant execute on function public.submit_proposal(uuid,integer,text,jsonb,jsonb,text,uuid),public.my_proposals(),
  public.moderation_queue(),public.decide_proposal(uuid,text,text),public.update_catalog_profile(text,boolean),
  public.catalog_session_profile() to authenticated;

commit;
