-- Generated review workspace migration; source candidates retain original hashes.
-- coding 228e9d7da37e2c7c90061aa6cc9e17cbbc2c1bb474448de360bf61e1d5e437f7
-- validation 2a36f0b200fa8a6bc74c6852f9643c6b5692b54c4e4679faca2fc0f980bdcc96
begin;
create table catalog_private.coding_items (
  binding_key text primary key check (binding_key ~ '^[0-9a-f]{64}$'),
  article_id uuid not null references catalog_private.articles(id),
  article_version integer not null check(article_version > 0),
  payload jsonb not null,
  current boolean not null default true,
  imported_at timestamptz not null default clock_timestamp(),
  manifest_hash text not null
);
create unique index coding_current_article on catalog_private.coding_items(article_id) where current;
create table catalog_private.coding_ai (
  binding_key text not null references catalog_private.coding_items(binding_key),
  pass text not null check(pass in ('A','B')),
  review_hash text not null check(review_hash ~ '^[0-9a-f]{64}$'),
  review_bytes text not null,
  assignment jsonb not null,
  reviewer_id text not null,
  thread_id text not null,
  primary key(binding_key,pass)
);
create table catalog_private.coding_tasks (
  id uuid primary key default gen_random_uuid(),
  binding_key text not null references catalog_private.coding_items(binding_key),
  user_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  revealed_at timestamptz,
  unique(binding_key,user_id), unique(id,user_id)
);
create index coding_tasks_user on catalog_private.coding_tasks(user_id,created_at,id);
create table catalog_private.coding_human (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  user_id uuid not null,
  request_id uuid not null,
  phase text not null check(phase in ('baseline','assisted')),
  assessment jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(task_id,phase), unique(user_id,request_id),
  foreign key(task_id,user_id) references catalog_private.coding_tasks(id,user_id)
);
create function catalog_private.coding_guard() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and tg_table_name='coding_items' and
    (to_jsonb(old)-'current')=(to_jsonb(new)-'current') then return new; end if;
 if tg_op='UPDATE' and tg_table_name='coding_tasks' and old.revealed_at is null and new.revealed_at is not null and
    (to_jsonb(old)-'revealed_at')=(to_jsonb(new)-'revealed_at') then return new; end if;
 raise exception 'Coding history is immutable' using errcode='55000';
end $$;
create trigger coding_items_guard before update or delete on catalog_private.coding_items for each row execute function catalog_private.coding_guard();
create trigger coding_tasks_guard before update or delete on catalog_private.coding_tasks for each row execute function catalog_private.coding_guard();
create trigger coding_ai_guard before update or delete on catalog_private.coding_ai for each row execute function catalog_private.immutable_row();
create trigger coding_human_guard before update or delete on catalog_private.coding_human for each row execute function catalog_private.immutable_row();

create function catalog_private.coding_sha(p_bytes text) returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(p_bytes,'UTF8')),'hex')
$$;
create function catalog_private.coding_no_local_paths(p jsonb) returns void language plpgsql set search_path='' as $fn$
declare x jsonb; s text;
begin
 if jsonb_typeof(p)='string' then
  s:=p#>>'{}';
  if s ~* 'file://' or s ~* $re$(^|[[:space:]"'(])/(Users|private|home|tmp|var|Volumes|mnt|opt|etc)/$re$ or
     s ~* $re$(^|[^[:alnum:]_])[A-Za-z]:[\\/]$re$ or s ~ $re$\\\\[A-Za-z0-9_.-]+[\\/]$re$ then
   raise exception 'Original AI review contains a local filesystem pointer; hold unchanged' using errcode='22023'; end if;
 elsif jsonb_typeof(p)='object' then for x in select value from jsonb_each(p) loop perform catalog_private.coding_no_local_paths(x); end loop;
 elsif jsonb_typeof(p)='array' then for x in select value from jsonb_array_elements(p) loop perform catalog_private.coding_no_local_paths(x); end loop;
 end if;
end $fn$;
-- Trusted-owner-only, atomic and non-overwriting. Bytes carry Python's original
-- digest representation; PostgreSQL verifies bytes then parses those same bytes.
create function catalog_private.import_coding(p_bytes text) returns jsonb
language plpgsql set search_path='' as $$
declare m jsonb:=p_bytes::jsonb; item jsonb; ai jsonb; b jsonb; a catalog_private.articles;
 old catalog_private.coding_items; previous text; k text; r jsonb; method text; h text; u text;
 inserted integer:=0; tasks integer:=0; mh text:=catalog_private.coding_sha(p_bytes);
begin
 if jsonb_typeof(m) is distinct from 'object' or m->>'schema_version' is distinct from '1' or jsonb_typeof(m->'items') is distinct from 'array' or jsonb_array_length(m->'items')>1000 or octet_length(p_bytes)>67108864 then
  raise exception 'Invalid coding manifest' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(m->'items') x group by x->>'article_id' having count(*)>1) then
  raise exception 'Duplicate manifest article' using errcode='23505'; end if;
 -- Same global order as all human operations: article before item.
 perform 1 from catalog_private.articles where id in (select (x->>'article_id')::uuid from jsonb_array_elements(m->'items') x) order by id for update;
 for item in select value from jsonb_array_elements(m->'items') loop
  b:=(item->>'binding_bytes')::jsonb;k:=item->>'binding_key';
  if catalog_private.coding_sha(item->>'binding_bytes') is distinct from k or
     b->>'uuid' is distinct from item->>'article_id' or (b->>'article_version')::int is distinct from (item->>'article_version')::int then
   raise exception 'Invalid exact coding binding' using errcode='22023'; end if;
  select * into a from catalog_private.articles where id=(item->>'article_id')::uuid;
  if not found or a.excluded or a.version<>(item->>'article_version')::int then raise exception 'Missing/excluded/stale catalog article' using errcode='40001'; end if;
  for method in select unnest(array['id','title','authors','year','journal','volume','issue','pages','url','doi']) loop
   if item->'citation'->method is distinct from (case when method='id' then to_jsonb(a.id::text) else coalesce(a.data->method,'null'::jsonb) end) then
    raise exception 'Catalog citation differs: %',method using errcode='40001'; end if;
  end loop;
  if b->>'title' is distinct from item->'citation'->>'title' or
     b->>'evidence_tier' is distinct from item->'source'->>'tier' then raise exception 'Source binding differs' using errcode='22023'; end if;
  for method,h in select * from (values('protocol','protocol_hash'),('codebook','codebook_hash'),('vocabulary','vocabulary_hash')) v loop
   if catalog_private.coding_sha(item->'method_bytes'->>method) is distinct from b->>h then raise exception 'Method bytes differ' using errcode='22023'; end if;
  end loop;
  if not(item->'source' ?& array['url','tier','coverage','redistribution']) or ((item->'source')-array['url','tier','coverage','redistribution','text'])<>'{}' or
     ((item->'source'->'redistribution')-array['allowed','license','evidence_hash'])<>'{}' then raise exception 'Unexpected private source fields' using errcode='22023'; end if;
  if item->'source'->>'url' is not null and not catalog_private.valid_http_url(item->'source'->>'url') then raise exception 'Invalid source link' using errcode='22023'; end if;
  if item->'source' ? 'text' and (catalog_private.coding_sha(item->>'source_evidence_bytes') is distinct from b->>'evidence_hash' or
    ((item->>'source_evidence_bytes')::jsonb)->>'text' is distinct from item->'source'->>'text' or
    ((item->>'source_evidence_bytes')::jsonb)->>'tier' is distinct from b->>'evidence_tier' or item->'source'->'redistribution'->>'allowed' is distinct from 'true' or
    length(btrim(coalesce(item->'source'->'redistribution'->>'license','')))=0 or
    item->'source'->'redistribution'->>'evidence_hash' is distinct from b->>'evidence_hash') then
   raise exception 'Source redistribution not authorized' using errcode='22023'; end if;
  if jsonb_typeof(item->'assessments')<>'array' or jsonb_array_length(item->'assessments')<>2 then raise exception 'An independent pair is required' using errcode='22023'; end if;
  if (item->'assessments'->0->>'reviewer_id') is not distinct from (item->'assessments'->1->>'reviewer_id') or
     (item->'assessments'->0->>'thread_id') is not distinct from (item->'assessments'->1->>'thread_id') or
     (item->'assessments'->0->'assignment'->>'assignment_id') is not distinct from (item->'assessments'->1->'assignment'->>'assignment_id') then
   raise exception 'Independent contexts required' using errcode='22023'; end if;
  select * into old from catalog_private.coding_items where binding_key=k;
  if found then
   if not old.current or old.payload<>(item-array['user_ids','expected_current']) then raise exception 'Conflicting/superseded import' using errcode='23505'; end if;
  else
   select binding_key into previous from catalog_private.coding_items where article_id=a.id and current;
   if previous is distinct from item->>'expected_current' then raise exception 'Current source changed since preparation' using errcode='40001'; end if;
   update catalog_private.coding_items set current=false where article_id=a.id and current;
   insert into catalog_private.coding_items(binding_key,article_id,article_version,payload,manifest_hash) values(k,a.id,a.version,item-array['user_ids','expected_current'],mh);
   inserted:=inserted+1;
  end if;
  for ai in select value from jsonb_array_elements(item->'assessments') loop
   r:=(ai->>'review_bytes')::jsonb;
   perform catalog_private.coding_no_local_paths(r);
   if catalog_private.coding_sha(ai->>'review_bytes') is distinct from ai->>'review_hash' or
      r->>'pass' not in ('A','B') or r->>'reviewer_id' is distinct from ai->>'reviewer_id' or coalesce(ai->>'reviewer_id','')='' or coalesce(ai->>'thread_id','')='' or
      r->>'assignment_id' is distinct from ai->'assignment'->>'assignment_id' or r->>'pass' is distinct from ai->'assignment'->>'pass' or
      not (ai->'assignment'->'uuids' @> jsonb_build_array(a.id::text)) then raise exception 'Invalid original AI identity/hash' using errcode='22023'; end if;
   for method in select unnest(array['uuid','title','evidence_hash','citation_hash','vocabulary_hash','protocol_hash','codebook_hash','evidence_tier']) loop
    if r->>method is distinct from b->>method or (method in ('protocol_hash','codebook_hash','vocabulary_hash') and ai->'assignment'->>method is distinct from b->>method) then raise exception 'AI binding differs' using errcode='22023'; end if;
   end loop;
   if exists(select 1 from catalog_private.coding_ai where binding_key=k and pass=r->>'pass' and
    (review_bytes<>ai->>'review_bytes' or assignment<>ai->'assignment' or thread_id<>ai->>'thread_id')) then raise exception 'Conflicting original AI assessment' using errcode='23505'; end if;
   insert into catalog_private.coding_ai values(k,r->>'pass',ai->>'review_hash',ai->>'review_bytes',ai->'assignment',ai->>'reviewer_id',ai->>'thread_id') on conflict do nothing;
  end loop;
  if (select count(*) from catalog_private.coding_ai where binding_key=k)<>2 then raise exception 'Both independent passes required' using errcode='22023'; end if;
  for u in select jsonb_array_elements_text(item->'user_ids') loop
   if not exists(select 1 from auth.users where id=u::uuid and not is_anonymous) then raise exception 'Known nonanonymous task identity required' using errcode='22023'; end if;
   insert into catalog_private.coding_tasks(binding_key,user_id) values(k,u::uuid) on conflict do nothing;
   if found then tasks:=tasks+1; end if;
  end loop;
 end loop;
 return jsonb_build_object('items_inserted',inserted,'tasks_inserted',tasks,'manifest_hash',mh);
end $$;

create function catalog_private.coding_owned(p_id uuid,p_binding text default null,p_version integer default null,p_lock boolean default false) returns catalog_private.coding_tasks
language plpgsql set search_path='' as $$
declare u uuid:=catalog_private.require_user(); t catalog_private.coding_tasks; i catalog_private.coding_items; a catalog_private.articles;
begin
 if p_lock then select * into t from catalog_private.coding_tasks where id=p_id and user_id=u for update;
 else select * into t from catalog_private.coding_tasks where id=p_id and user_id=u; end if;
 if not found then raise exception 'Assigned coding task required' using errcode='42501'; end if;
 if p_lock then
  select a1.* into a from catalog_private.articles a1 join catalog_private.coding_items i1 on i1.article_id=a1.id where i1.binding_key=t.binding_key for share of a1;
  select * into i from catalog_private.coding_items where binding_key=t.binding_key for share;
  if not i.current or a.excluded or a.version<>i.article_version or p_binding is distinct from i.binding_key or p_version is distinct from i.article_version then
   raise exception 'Coding source/method/article version is stale' using errcode='40001'; end if;
 end if;
 return t;
end $$;
create function catalog_private.coding_summary(t catalog_private.coding_tasks) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',t.id,'article_id',i.article_id,'article_version',i.article_version,'binding_key',i.binding_key,
 'citation',i.payload->'citation','baseline_saved',exists(select 1 from catalog_private.coding_human h where h.task_id=t.id and h.phase='baseline'),
 'revealed_at',t.revealed_at,'stale',not i.current or a.excluded or a.version<>i.article_version)
 from catalog_private.coding_items i join catalog_private.articles a on a.id=i.article_id where i.binding_key=t.binding_key
$$;
create function public.coding_tasks(p_after_task_id uuid default null,p_limit integer default 100) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user(); cursor_row catalog_private.coding_tasks; result jsonb; next_id uuid; total bigint;
begin
 if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'Queue limit must be 1..100' using errcode='22023'; end if;
 if p_after_task_id is not null then
  select * into cursor_row from catalog_private.coding_tasks where id=p_after_task_id and user_id=u;
  if not found then raise exception 'Owned cursor required' using errcode='42501'; end if;
 end if;
 select coalesce(jsonb_agg(catalog_private.coding_summary(t) order by t.created_at,t.id),'[]') into result from
 (select * from catalog_private.coding_tasks q where q.user_id=u and (p_after_task_id is null or (q.created_at,q.id)>(cursor_row.created_at,cursor_row.id)) order by q.created_at,q.id limit p_limit) t;
 if jsonb_array_length(result)>0 then
  next_id:=(result->(jsonb_array_length(result)-1)->>'id')::uuid;
  if not exists(select 1 from catalog_private.coding_tasks q join catalog_private.coding_tasks last on last.id=next_id where q.user_id=u and (q.created_at,q.id)>(last.created_at,last.id)) then next_id:=null; end if;
 end if;
 select count(*) into total from catalog_private.coding_tasks where user_id=u;
 return jsonb_build_object('tasks',result,'next_cursor',next_id,'total',total);
end $$;
create function public.coding_task(p_task_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare t catalog_private.coding_tasks:=catalog_private.coding_owned(p_task_id); i catalog_private.coding_items;
begin
 select * into i from catalog_private.coding_items where binding_key=t.binding_key;
 return catalog_private.coding_summary(t)||jsonb_build_object('bindings',(i.payload->>'binding_bytes')::jsonb,'source',i.payload->'source','method',jsonb_build_object(
 'protocol',(i.payload->'method_bytes'->>'protocol')::jsonb,'codebook',(i.payload->'method_bytes'->>'codebook')::jsonb,'vocabulary',(i.payload->'method_bytes'->>'vocabulary')::jsonb),
 'human_assessments',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'request_id',h.request_id,'phase',h.phase,'assessment',h.assessment,'created_at',h.created_at) order by h.created_at),'[]') from catalog_private.coding_human h where h.task_id=t.id and h.user_id=t.user_id));
end $$;
create function catalog_private.coding_validate_human(p jsonb,i catalog_private.coding_items,phase text) returns void
language plpgsql set search_path='' as $$
declare v jsonb:=(i.payload->'method_bytes'->>'vocabulary')::jsonb;
 c jsonb:=(i.payload->'method_bytes'->>'codebook')::jsonb; x jsonb; k text; seen text[]:='{}'; feedback text[]:='{}';
begin
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>131072 or
    not(p ?& array['labels','candidates','article_kind','disposition','empty_reasons','gaps','inspected_coverage','evidence','prior_exposure','source_alignment','ai_feedback']) or
    (p-array['labels','candidates','article_kind','disposition','empty_reasons','gaps','inspected_coverage','evidence','prior_exposure','source_alignment','ai_feedback'])<>'{}' then
  raise exception 'Invalid human assessment fields' using errcode='22023'; end if;
 foreach k in array array['article_kind','disposition','inspected_coverage','source_alignment'] loop
  if jsonb_typeof(p->k) is distinct from 'string' then raise exception 'Human strings required' using errcode='22023'; end if;
 end loop;
 if p->>'article_kind' not in ('empirical','simulation','mixed','review','biographical','other','undetermined') or
    p->>'disposition' not in ('supported','provisional','insufficient_source','needs_human') or
    p->>'source_alignment' not in ('packet_text','external_source','not_accessed') or
    jsonb_typeof(p->'prior_exposure'->'canonical') is distinct from 'boolean' or jsonb_typeof(p->'prior_exposure'->'ai') is distinct from 'boolean' or
    ((p->'prior_exposure')-array['canonical','ai'])<>'{}' or
    length(btrim(coalesce(p->>'inspected_coverage','')))=0 then raise exception 'Describe actual human source/exposure' using errcode='22023'; end if;
 if p->>'source_alignment'='packet_text' then
  if p->'evidence'->>'basis'='full_text' and i.payload->'source'->>'tier' not in ('full_text','ocr_text') then raise exception 'Packet is not full text' using errcode='22023'; end if;
  if i.payload->'source'->>'tier' in ('stored_abstract','title_only','unavailable') and jsonb_array_length(p->'labels')>0 then raise exception 'Unverified packet source cannot support labels' using errcode='22023'; end if;
 end if;
 if phase='assisted' and p->'prior_exposure'->>'ai'<>'true' then raise exception 'Assisted review follows AI exposure' using errcode='22023'; end if;
 if p->>'source_alignment'='packet_text' and not(i.payload->'source' ? 'text') then raise exception 'Packet source text was not served' using errcode='22023'; end if;
 -- Private research coding can truthfully record no URL only when no link or
 -- DOI exists in this immutable task. Public contribution evidence is unchanged.
 if p->'evidence'->'source_url'='null'::jsonb then
  if jsonb_typeof(p->'evidence') is distinct from 'object' or octet_length((p->'evidence')::text)>24000 or
     not(p->'evidence' ?& array['basis','locator','source_url','rationale']) or ((p->'evidence')-array['basis','locator','source_url','rationale'])<>'{}' or
     p->'evidence'->>'basis' not in ('metadata','not_accessed') or p->>'source_alignment'<>'not_accessed' or
     p->'labels'<>'[]'::jsonb or p->'candidates'<>'[]'::jsonb or p->>'article_kind'<>'undetermined' or p->>'disposition'<>'insufficient_source' or
     nullif(btrim(coalesce(i.payload->'source'->>'url','')),'') is not null or
     nullif(btrim(coalesce(i.payload->'citation'->>'url','')),'') is not null or
     nullif(btrim(coalesce(i.payload->'citation'->>'doi','')),'') is not null then
   raise exception 'Null source URL requires a pinned unlinked insufficient-source assessment' using errcode='22023'; end if;
  foreach k in array array['basis','locator','rationale'] loop
   if jsonb_typeof(p->'evidence'->k) is distinct from 'string' or length(p->'evidence'->>k)>(case k when 'basis' then 20 when 'locator' then 2000 else 10000 end) then
    raise exception 'Invalid unavailable-source evidence field' using errcode='22023'; end if;
  end loop;
  if btrim(p->'evidence'->>'rationale')='' then raise exception 'Explain the unavailable source' using errcode='22023'; end if;
 else
  perform catalog_private.validate_evidence(p->'evidence','review',case when p->>'disposition'='supported' then 'agree' else 'insufficient' end);
 end if;
 if p->>'disposition'='supported' and p->'evidence'->>'basis'<>'full_text' then raise exception 'Full text required for support' using errcode='22023'; end if;
 foreach k in array array['labels','candidates','gaps','ai_feedback'] loop
  if jsonb_typeof(p->k) is distinct from 'array' then raise exception 'Human arrays required' using errcode='22023'; end if;
 end loop;
 if p->>'source_alignment'='not_accessed' or p->'evidence'->>'basis' in ('metadata','not_accessed') or (p->>'source_alignment'='packet_text' and i.payload->'source'->>'tier' in ('stored_abstract','title_only','unavailable')) then
  if p->>'article_kind'<>'undetermined' or p->>'disposition'<>'insufficient_source' or jsonb_array_length(p->'gaps')=0 then raise exception 'Source-limited human assessments require explicit uncertainty' using errcode='22023'; end if;
 end if;
 if p->>'source_alignment'='not_accessed' or p->'evidence'->>'basis' in ('metadata','not_accessed') or p->>'article_kind' not in ('empirical','simulation','mixed') then
  if jsonb_array_length(p->'labels')<>0 then raise exception 'Cannot affirm labels without suitable inspected evidence' using errcode='22023'; end if;
 end if;
 for x in select value from jsonb_array_elements(p->'labels') loop
  if jsonb_typeof(x) is distinct from 'object' or exists(select 1 from jsonb_each(x) kv where jsonb_typeof(kv.value)<>'string') then raise exception 'Label strings required' using errcode='22023'; end if;
  if not(x ?& array['term','kind','role','finding','locator','support']) or (x-array['term','kind','role','finding','locator','support'])<>'{}' or
    v->> (x->>'term') is distinct from x->>'kind' or not(v ? (x->>'term')) or
    c->'labels'->(x->>'term')->>'unresolved_boundary'='true' or x->>'term'=any(seen) or
    x->>'role' not in ('focal','comparison','training') or x->>'finding' not in ('implemented','observed') or
    (x->>'kind' in ('principle','phenomenon') and x->>'finding'<>'observed') or
    length(btrim(coalesce(x->>'locator','')))=0 or length(btrim(coalesce(x->>'support','')))=0 then raise exception 'Invalid/held human label' using errcode='22023'; end if;
  if not(c->'labels' ? (x->>'term')) and (p->>'disposition'='supported' or jsonb_array_length(p->'gaps')=0) then raise exception 'Missing criteria require provisional status and gap' using errcode='22023'; end if;
  seen:=array_append(seen,x->>'term');
 end loop;
 foreach k in array array['candidates','gaps'] loop
  for x in select value from jsonb_array_elements(p->k) loop
   if jsonb_typeof(x)<>'string' or length(btrim(x#>>'{}'))=0 then raise exception 'Describe candidates and gaps' using errcode='22023'; end if;
  end loop;
 end loop;
 if exists(select 1 from jsonb_array_elements_text(p->'candidates') candidate(value) where candidate.value=any(seen)) or
    (select count(*)<>count(distinct candidate.value) from jsonb_array_elements_text(p->'candidates') candidate(value)) then raise exception 'Repeated/affirmed candidate' using errcode='22023'; end if;
 if jsonb_array_length(p->'candidates')>0 and (p->>'disposition'<>'needs_human' or jsonb_array_length(p->'gaps')=0) then raise exception 'Candidates require human disposition and gaps' using errcode='22023'; end if;
 if jsonb_typeof(p->'empty_reasons') is distinct from 'object' or not(p->'empty_reasons' ?& array['processes','principles','other_tags']) or ((p->'empty_reasons')-array['processes','principles','other_tags'])<>'{}' then raise exception 'Empty reasons required' using errcode='22023'; end if;
 foreach k in array array['processes','principles','other_tags'] loop
  if jsonb_typeof(p->'empty_reasons'->k) is distinct from 'string' or
    (length(btrim(p->'empty_reasons'->>k))=0 and not exists(select 1 from jsonb_array_elements(p->'labels') l where
    case k when 'processes' then l->>'kind'='process' when 'principles' then l->>'kind'='principle' else l->>'kind' in ('measure','model','phenomenon') end)) then raise exception 'Explain empty label categories' using errcode='22023'; end if;
 end loop;
 if phase='baseline' and jsonb_array_length(p->'ai_feedback')<>0 then raise exception 'Baseline cannot assess unrevealed AI' using errcode='22023'; end if;
 if phase='assisted' then
  if jsonb_array_length(p->'ai_feedback')<>2 then raise exception 'Assess both pinned AI ratings' using errcode='22023'; end if;
  for x in select value from jsonb_array_elements(p->'ai_feedback') loop
   if jsonb_typeof(x) is distinct from 'object' or exists(select 1 from jsonb_each(x) kv where jsonb_typeof(kv.value)<>'string') then raise exception 'Feedback strings required' using errcode='22023'; end if;
   if not(x ?& array['pass','review_hash','outcome','rationale']) or (x-array['pass','review_hash','outcome','rationale'])<>'{}' or
      x->>'pass'=any(feedback) or x->>'outcome' not in ('agree','disagree','insufficient') or length(btrim(coalesce(x->>'rationale','')))<20 or
      not exists(select 1 from catalog_private.coding_ai a where a.binding_key=i.binding_key and a.pass=x->>'pass' and a.review_hash=x->>'review_hash') then raise exception 'Invalid pinned AI feedback' using errcode='22023'; end if;
   feedback:=array_append(feedback,x->>'pass');
  end loop;
 end if;
end $$;
create function catalog_private.coding_human_receipt(h catalog_private.coding_human) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',h.id,'task_id',h.task_id,'phase',h.phase,'created_at',h.created_at)
$$;
create function catalog_private.save_coding(p_task_id uuid,p_binding_key text,p_article_version integer,p_assessment jsonb,p_request_id uuid,p_phase text) returns jsonb
language plpgsql set search_path='' as $$
declare u uuid:=catalog_private.require_user(); t catalog_private.coding_tasks; i catalog_private.coding_items; prior catalog_private.coding_human; h catalog_private.coding_human;
begin
 if p_request_id is null then raise exception 'Request ID required' using errcode='22023'; end if;
 t:=catalog_private.coding_owned(p_task_id); -- ownership before looking up receipts
 perform 1 from catalog_private.coding_tasks where id=t.id for update;
 select * into prior from catalog_private.coding_human where user_id=u and request_id=p_request_id;
 if found then
  if prior.task_id<>p_task_id or prior.phase<>p_phase or prior.assessment is distinct from p_assessment or p_binding_key is distinct from t.binding_key or
    p_article_version is distinct from (select article_version from catalog_private.coding_items where binding_key=t.binding_key) then
   raise exception 'Conflicting request retry' using errcode='22023'; end if;
  return catalog_private.coding_human_receipt(prior);
 end if;
 t:=catalog_private.coding_owned(p_task_id,p_binding_key,p_article_version,true);
 select * into i from catalog_private.coding_items where binding_key=t.binding_key;
 if p_phase='baseline' and t.revealed_at is not null then raise exception 'AI already exposed' using errcode='55000'; end if;
 if p_phase='assisted' and (t.revealed_at is null or not exists(select 1 from catalog_private.coding_human where task_id=t.id and phase='baseline')) then raise exception 'Save baseline and reveal first' using errcode='55000'; end if;
 perform catalog_private.coding_validate_human(p_assessment,i,p_phase);
 insert into catalog_private.coding_human(task_id,user_id,request_id,phase,assessment) values(t.id,u,p_request_id,p_phase,p_assessment) returning * into h;
 return catalog_private.coding_human_receipt(h);
end $$;
create function public.save_coding_baseline(p_task_id uuid,p_binding_key text,p_article_version integer,p_assessment jsonb,p_request_id uuid) returns jsonb
language sql security definer set search_path='' as $$ select catalog_private.save_coding(p_task_id,p_binding_key,p_article_version,p_assessment,p_request_id,'baseline') $$;
create function public.save_coding_assisted(p_task_id uuid,p_binding_key text,p_article_version integer,p_assessment jsonb,p_request_id uuid) returns jsonb
language sql security definer set search_path='' as $$ select catalog_private.save_coding(p_task_id,p_binding_key,p_article_version,p_assessment,p_request_id,'assisted') $$;
create function public.reveal_coding_ai(p_task_id uuid,p_binding_key text,p_article_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t catalog_private.coding_tasks:=catalog_private.coding_owned(p_task_id,p_binding_key,p_article_version,true); ratings jsonb;
begin
 if not exists(select 1 from catalog_private.coding_human where task_id=t.id and phase='baseline') then raise exception 'Save baseline before reveal' using errcode='55000'; end if;
 if t.revealed_at is null then update catalog_private.coding_tasks set revealed_at=clock_timestamp() where id=t.id returning * into t; end if;
 select jsonb_agg(jsonb_build_object('pass',a.pass,'assignment_id',a.assignment->>'assignment_id','reviewer_id',a.reviewer_id,'review_hash',a.review_hash,'review',a.review_bytes::jsonb) order by a.pass) into ratings from catalog_private.coding_ai a where a.binding_key=t.binding_key;
 return jsonb_build_object('task_id',t.id,'binding_key',t.binding_key,'article_version',p_article_version,'revealed_at',t.revealed_at,'assessments',ratings);
end $$;

alter table catalog_private.coding_items enable row level security;
alter table catalog_private.coding_ai enable row level security;
alter table catalog_private.coding_tasks enable row level security;
alter table catalog_private.coding_human enable row level security;
revoke all on catalog_private.coding_items,catalog_private.coding_ai,catalog_private.coding_tasks,catalog_private.coding_human from public,anon,authenticated;
revoke execute on function catalog_private.coding_guard(),catalog_private.coding_sha(text),catalog_private.coding_no_local_paths(jsonb),catalog_private.import_coding(text),
 catalog_private.coding_owned(uuid,text,integer,boolean),catalog_private.coding_summary(catalog_private.coding_tasks),
 catalog_private.coding_validate_human(jsonb,catalog_private.coding_items,text),catalog_private.coding_human_receipt(catalog_private.coding_human),
 catalog_private.save_coding(uuid,text,integer,jsonb,uuid,text) from public,anon,authenticated;
revoke execute on function public.coding_tasks(uuid,integer),public.coding_task(uuid),public.save_coding_baseline(uuid,text,integer,jsonb,uuid),public.save_coding_assisted(uuid,text,integer,jsonb,uuid),public.reveal_coding_ai(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.coding_tasks(uuid,integer),public.coding_task(uuid),public.save_coding_baseline(uuid,text,integer,jsonb,uuid),public.save_coding_assisted(uuid,text,integer,jsonb,uuid),public.reveal_coding_ai(uuid,text,integer) to authenticated;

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
