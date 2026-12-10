-- LOCAL CANDIDATE ONLY. Apply after catalog and coding-review.sql in an isolated DB.
begin;
-- Empty until the owner explicitly approves exact, rights-reviewed bindings.
create table catalog_private.validation_pool (
 binding_key text primary key references catalog_private.coding_items(binding_key),
 enabled boolean not null default false,
 approved_at timestamptz not null default clock_timestamp()
);
create table catalog_private.validation_tasks (
 id uuid primary key default gen_random_uuid(),
 binding_key text not null references catalog_private.coding_items(binding_key),
 user_id uuid not null,
 exposed_at timestamptz not null default clock_timestamp(),
 unique(binding_key,user_id),unique(id,user_id)
);
create index validation_tasks_user on catalog_private.validation_tasks(user_id,exposed_at,id);
create table catalog_private.validation_exposures (
 user_id uuid not null,article_id uuid not null references catalog_private.articles(id),
 exposed_at timestamptz not null default clock_timestamp(),primary key(user_id,article_id)
);
create table catalog_private.validation_assessments (
 id uuid primary key default gen_random_uuid(), task_id uuid not null unique,
 user_id uuid not null, request_id uuid not null, base_pass text not null check(base_pass in ('A','B')),
 outcome text not null check(outcome in ('confirmed','changed','insufficient')),
 assessment jsonb not null,created_at timestamptz not null default clock_timestamp(),
 unique(user_id,request_id),foreign key(task_id,user_id) references catalog_private.validation_tasks(id,user_id)
);
create index validation_assessments_user on catalog_private.validation_assessments(user_id,created_at,id);
create trigger validation_tasks_immutable before update or delete on catalog_private.validation_tasks for each row execute function catalog_private.immutable_row();
create trigger validation_exposures_immutable before update or delete on catalog_private.validation_exposures for each row execute function catalog_private.immutable_row();
create trigger validation_assessments_immutable before update or delete on catalog_private.validation_assessments for each row execute function catalog_private.immutable_row();

create function catalog_private.validation_exposure_lock(u uuid,a uuid) returns void language sql set search_path='' as $$
 select pg_advisory_xact_lock(hashtextextended('catalog-ai-exposure:'||u::text||':'||a::text,0))
$$;
-- VOLATILE is intentional: after waiting for the exposure advisory lock, a new
-- READ COMMITTED snapshot must see a concurrent claim's committed exposure.
create function catalog_private.known_ai_exposure(u uuid,a uuid) returns boolean language sql volatile set search_path='' as $$
 select exists(select 1 from catalog_private.validation_exposures e where e.user_id=u and e.article_id=a)
 or exists(select 1 from catalog_private.coding_tasks t join catalog_private.coding_items i on i.binding_key=t.binding_key where t.user_id=u and i.article_id=a and t.revealed_at is not null)
$$;
create function catalog_private.coding_baseline_exposure_guard() returns trigger language plpgsql set search_path='' as $$
declare a uuid;
begin
 if new.phase='baseline' then
  select i.article_id into a from catalog_private.coding_tasks t join catalog_private.coding_items i on i.binding_key=t.binding_key where t.id=new.task_id and t.user_id=new.user_id;
  perform catalog_private.validation_exposure_lock(new.user_id,a);
  if catalog_private.known_ai_exposure(new.user_id,a) and new.assessment->'prior_exposure'->>'ai' is distinct from 'true' then
   raise exception 'AI was already released to this account. Reload and disclose prior AI exposure.' using errcode='PT409';
  end if;
 end if;return new;
end $$;
create trigger coding_baseline_known_exposure before insert on catalog_private.coding_human for each row execute function catalog_private.coding_baseline_exposure_guard();
create or replace function catalog_private.coding_summary(t catalog_private.coding_tasks) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',t.id,'article_id',i.article_id,'article_version',i.article_version,'binding_key',i.binding_key,
 'citation',i.payload->'citation','baseline_saved',exists(select 1 from catalog_private.coding_human h where h.task_id=t.id and h.phase='baseline'),
 'revealed_at',t.revealed_at,'stale',not i.current or a.excluded or a.version<>i.article_version,
 'known_ai_exposure',catalog_private.known_ai_exposure(t.user_id,i.article_id))
 from catalog_private.coding_items i join catalog_private.articles a on a.id=i.article_id where i.binding_key=t.binding_key
$$;
create function catalog_private.validation_science(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('article_kind',p->'article_kind','disposition',p->'disposition','labels',p->'labels','candidates',p->'candidates','empty_reasons',p->'empty_reasons','gaps',p->'gaps')
$$;
create function catalog_private.validation_receipt(h catalog_private.validation_assessments) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',h.id,'task_id',h.task_id,'phase','ai_assisted_first','base_pass',h.base_pass,'outcome',h.outcome,'created_at',h.created_at)
$$;
create function catalog_private.validation_owned(p_task uuid,p_lock boolean default false) returns catalog_private.validation_tasks language plpgsql set search_path='' as $$
declare u uuid:=catalog_private.require_user(); t catalog_private.validation_tasks;
begin
 if p_lock then select * into t from catalog_private.validation_tasks where id=p_task and user_id=u for update;
 else select * into t from catalog_private.validation_tasks where id=p_task and user_id=u;end if;
 if not found then raise exception 'Owned validation task required' using errcode='42501';end if;return t;
end $$;
create function catalog_private.validation_current(t catalog_private.validation_tasks) returns catalog_private.coding_items language plpgsql set search_path='' as $$
declare i catalog_private.coding_items; a catalog_private.articles; enabled boolean;
begin
 select a1.* into a from catalog_private.articles a1 join catalog_private.coding_items i1 on i1.article_id=a1.id where i1.binding_key=t.binding_key for share of a1;
 select * into i from catalog_private.coding_items where binding_key=t.binding_key for share;
 select p.enabled into enabled from catalog_private.validation_pool p where p.binding_key=t.binding_key for share;
 if not i.current or a.excluded or a.version<>i.article_version or enabled is distinct from true then raise exception 'Validation source/method/article changed' using errcode='40001';end if;
 return i;
end $$;
create function public.validation_task(p_task_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare t catalog_private.validation_tasks:=catalog_private.validation_owned(p_task_id);i catalog_private.coding_items;a catalog_private.articles;h catalog_private.validation_assessments;ratings jsonb;src jsonb;released boolean;
begin
 select * into i from catalog_private.coding_items where binding_key=t.binding_key;
 select * into a from catalog_private.articles where id=i.article_id for share;
 select p.enabled into released from catalog_private.validation_pool p where p.binding_key=i.binding_key for share;
 select * into h from catalog_private.validation_assessments where task_id=t.id and user_id=t.user_id;
 -- Withdrawal closes every content path, including an old task URL. The user's
 -- own immutable work/receipt remains available without re-releasing source or AI.
 if a.excluded or released is distinct from true then
  return jsonb_build_object('id',t.id,'article_id',i.article_id,'article_version',i.article_version,'binding_key',t.binding_key,
   'exposed_at',t.exposed_at,'stale',true,'access_withdrawn',true,
   'saved',case when h.id is null then null else catalog_private.validation_receipt(h)||jsonb_build_object('assessment',h.assessment) end);
 end if;
 perform catalog_private.validation_exposure_lock(t.user_id,i.article_id);
 insert into catalog_private.validation_exposures(user_id,article_id) values(t.user_id,i.article_id) on conflict do nothing;
 -- Only scientific fields are projected. Never return raw reviews, native identities,
 -- assignments, source bytes, operational diagnostics, or private owner queues.
 select jsonb_agg(jsonb_build_object('pass',r.pass,'review_hash',r.review_hash,'review',catalog_private.validation_science(r.review_bytes::jsonb)||jsonb_build_object('inspected_coverage',(r.review_bytes::jsonb)->'inspected_coverage')) order by r.pass)
 into ratings from catalog_private.coding_ai r where r.binding_key=i.binding_key;
 src:=jsonb_build_object('url',i.payload->'source'->'url','tier',i.payload->'source'->'tier','coverage',i.payload->'source'->'coverage','redistribution',jsonb_build_object('allowed',i.payload->'source'->'redistribution'->'allowed','license',i.payload->'source'->'redistribution'->'license'));
 if i.payload->'source'->'redistribution'->>'allowed'='true' and i.payload->'source' ? 'text' then src:=src||jsonb_build_object('text',i.payload->'source'->'text');end if;
 return jsonb_build_object('id',t.id,'article_id',i.article_id,'article_version',i.article_version,'binding_key',t.binding_key,
 'citation',i.payload->'citation','bindings',(i.payload->>'binding_bytes')::jsonb,'source',src,
 'method',jsonb_build_object('protocol',(i.payload->'method_bytes'->>'protocol')::jsonb,'codebook',(i.payload->'method_bytes'->>'codebook')::jsonb,'vocabulary',(i.payload->'method_bytes'->>'vocabulary')::jsonb),
 'exposed_at',t.exposed_at,'stale',not i.current or a.excluded or a.version<>i.article_version or not exists(select 1 from catalog_private.validation_pool p where p.binding_key=i.binding_key and p.enabled),
 'ai_assessments',ratings,'saved',case when h.id is null then null else catalog_private.validation_receipt(h)||jsonb_build_object('assessment',h.assessment) end);
end $$;
create function public.claim_validation_task() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.validation_tasks;i catalog_private.coding_items;
begin
 -- Serializes this user's double-clicks/tabs; never serializes all contributors.
 perform pg_advisory_xact_lock(hashtextextended('catalog-validation-claim:'||u::text,0));
 select q.* into t from catalog_private.validation_tasks q join catalog_private.coding_items ci on ci.binding_key=q.binding_key join catalog_private.articles a on a.id=ci.article_id join catalog_private.validation_pool p on p.binding_key=ci.binding_key
 where q.user_id=u and ci.current and not a.excluded and a.version=ci.article_version and p.enabled and not exists(select 1 from catalog_private.validation_assessments h where h.task_id=q.id)
 order by q.exposed_at,q.id limit 1;
 if not found then
  select ci.* into i from catalog_private.validation_pool p join catalog_private.coding_items ci on ci.binding_key=p.binding_key join catalog_private.articles a on a.id=ci.article_id
  where p.enabled and ci.current and not a.excluded and a.version=ci.article_version and not exists(select 1 from catalog_private.validation_tasks q where q.user_id=u and q.binding_key=ci.binding_key)
  order by ci.article_id limit 1 for share of a,ci,p;
  if not found then return null;end if;
  perform catalog_private.validation_exposure_lock(u,i.article_id);
  insert into catalog_private.validation_exposures(user_id,article_id) values(u,i.article_id) on conflict do nothing;
  insert into catalog_private.validation_tasks(binding_key,user_id) values(i.binding_key,u) returning * into t;
 else
  i:=catalog_private.validation_current(t);
  perform catalog_private.validation_exposure_lock(u,i.article_id);
  insert into catalog_private.validation_exposures(user_id,article_id) values(u,i.article_id) on conflict do nothing;
 end if;
 return public.validation_task(t.id);
end $$;
create function public.save_validation_assessment(p_task_id uuid,p_binding_key text,p_article_version integer,p_base_pass text,p_assessment jsonb,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.validation_tasks:=catalog_private.validation_owned(p_task_id,true);i catalog_private.coding_items;prior catalog_private.validation_assessments;h catalog_private.validation_assessments;base jsonb;result text;
begin
 if p_request_id is null or p_base_pass is null or p_base_pass not in ('A','B') then raise exception 'Request ID and base pass required' using errcode='22023';end if;
 select * into prior from catalog_private.validation_assessments where user_id=u and request_id=p_request_id;
 if found then
  if prior.task_id<>t.id or prior.base_pass<>p_base_pass or prior.assessment is distinct from p_assessment or p_binding_key is distinct from t.binding_key or p_article_version is distinct from (select article_version from catalog_private.coding_items where binding_key=t.binding_key) then raise exception 'Conflicting retry' using errcode='22023';end if;
  return catalog_private.validation_receipt(prior);
 end if;
 i:=catalog_private.validation_current(t);
 if p_binding_key is distinct from i.binding_key or p_article_version is distinct from i.article_version then raise exception 'Validation binding changed' using errcode='40001';end if;
 perform catalog_private.coding_validate_human(p_assessment,i,'assisted');
 select review_bytes::jsonb into base from catalog_private.coding_ai where binding_key=i.binding_key and pass=p_base_pass;
 if base is null then raise exception 'Pinned base AI missing' using errcode='55000';end if;
 result:=case when p_assessment->>'disposition'='insufficient_source' then 'insufficient' when catalog_private.validation_science(base)=catalog_private.validation_science(p_assessment) then 'confirmed' else 'changed' end;
 insert into catalog_private.validation_assessments(task_id,user_id,request_id,base_pass,outcome,assessment) values(t.id,u,p_request_id,p_base_pass,result,p_assessment) returning * into h;
 return catalog_private.validation_receipt(h);
end $$;
create function public.validation_stats() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();result jsonb;
begin
 select jsonb_build_object('completed',count(*),'confirmed',count(*) filter(where h.outcome='confirmed'),'changed',count(*) filter(where h.outcome='changed'),'insufficient',count(*) filter(where h.outcome='insufficient'),'articles',count(distinct i.article_id)) into result
 from catalog_private.validation_assessments h join catalog_private.validation_tasks t on t.id=h.task_id join catalog_private.coding_items i on i.binding_key=t.binding_key where h.user_id=u;
 return result;
end $$;
create or replace function public.catalog_contributors() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(c) order by c.score desc,c.display_name,c.id),'[]'::jsonb) from (
 select pr.public_id id,pr.display_name,coalesce(p.corrections,0) corrections,coalesce(p.reviews,0) reviews,coalesce(p.submissions,0) submissions,coalesce(p.score,0) score,coalesce(v.n,0) validations
 from catalog_private.profiles pr left join lateral(select count(*) filter(where kind='edit') corrections,count(*) filter(where kind='review') reviews,count(*) filter(where kind='new') submissions,count(*) score from catalog_private.proposals where user_id=pr.user_id and status='accepted') p on true
 left join lateral(select count(*) n from catalog_private.validation_assessments where user_id=pr.user_id) v on true
 where pr.public_credit and(coalesce(p.score,0)>0 or coalesce(v.n,0)>0))c
$$;
alter table catalog_private.validation_pool enable row level security;
alter table catalog_private.validation_tasks enable row level security;
alter table catalog_private.validation_exposures enable row level security;
alter table catalog_private.validation_assessments enable row level security;
revoke all on catalog_private.validation_pool,catalog_private.validation_tasks,catalog_private.validation_exposures,catalog_private.validation_assessments from public,anon,authenticated;
revoke execute on function catalog_private.validation_exposure_lock(uuid,uuid),catalog_private.known_ai_exposure(uuid,uuid),catalog_private.coding_baseline_exposure_guard(),catalog_private.validation_science(jsonb),catalog_private.validation_receipt(catalog_private.validation_assessments),catalog_private.validation_owned(uuid,boolean),catalog_private.validation_current(catalog_private.validation_tasks) from public,anon,authenticated;
revoke execute on function public.claim_validation_task(),public.validation_task(uuid),public.save_validation_assessment(uuid,text,integer,text,jsonb,uuid),public.validation_stats() from public,anon,authenticated;
grant execute on function public.claim_validation_task(),public.validation_task(uuid),public.save_validation_assessment(uuid,text,integer,text,jsonb,uuid),public.validation_stats() to authenticated;
commit;
