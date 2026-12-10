\set ON_ERROR_STOP on
begin;
create function pg_temp.check(p boolean,label text) returns void language plpgsql as $$begin if p is distinct from true then raise exception 'FAIL: %',label; end if; raise notice 'PASS: %',label; end $$;
create function pg_temp.error(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q; exception when others then get stacked diagnostics got=returned_sqlstate; if got<>state then raise exception 'FAIL % expected %, got %: %',label,state,got,sqlerrm; end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % no error',label;end $$;
select id as task, binding_key as binding from catalog_private.coding_tasks where user_id='10000000-0000-0000-0000-000000000081' \gset
select pg_temp.check((select count(*)=4 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog_private' and c.relname in ('coding_items','coding_ai','coding_tasks','coding_human')),'four private RLS tables');
select pg_temp.check((select bool_and(not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='catalog_private'),'private import/helpers not executable by browser roles');
select pg_temp.check((select bool_and(p.proconfig @> array['search_path=""']) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like '%coding%' and p.prosecdef),'RPC empty search path');
select pg_temp.error('update catalog_private.coding_ai set reviewer_id=''forged''','55000','AI judgments immutable');
select pg_temp.error('delete from catalog_private.coding_tasks','55000','tasks/exposure history immutable');
set local role anon;
select pg_temp.error('select public.coding_tasks()','42501','anonymous role cannot list tasks');
select pg_temp.error('select * from catalog_private.coding_items','42501','anonymous role cannot read sources');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000083","user_metadata":{"role":"admin"}}',true);
select pg_temp.error('select public.coding_tasks()','42501','anonymous Auth account rejected despite forged role');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000082","user_metadata":{"role":"admin"}}',true);
select pg_temp.check(public.coding_tasks()->'tasks'='[]','other user sees no tasks');
select pg_temp.error(format('select public.coding_task(%L)',:'task'),'42501','cross-user task denied');
select pg_temp.error(format('select public.reveal_coding_ai(%L,%L,1)',:'task',:'binding'),'42501','cross-user reveal denied');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000081"}',true);
select pg_temp.check(jsonb_array_length(public.coding_tasks()->'tasks')=1,'assigned reviewer sees own task');
select pg_temp.check(not(public.coding_task(:'task') ?| array['assessments','review','reviewer_id','user_id']) and not(public.coding_task(:'task')->'source' ? 'text'),'blind task has no AI labels or unlicensed source text');
select pg_temp.error(format('select public.reveal_coding_ai(%L,%L,1)',:'task',:'binding'),'55000','prebaseline reveal denied');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,2,''{}'',gen_random_uuid())',:'task',:'binding'),'40001','forged version denied');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,''{}'',gen_random_uuid())',:'task',repeat('0',64)),'40001','forged binding denied');
reset role;
-- Reusable valid fixture follows the real assessment shape; it is not an accuracy test.
create function pg_temp.assessment() returns jsonb language sql as $$ select '{"labels":[],"candidates":[],"article_kind":"undetermined","disposition":"insufficient_source","empty_reasons":{"processes":"No sufficient evidence","principles":"No sufficient evidence","other_tags":"No sufficient evidence"},"gaps":["Source not accessed"],"inspected_coverage":"Source link recorded; body not accessed","evidence":{"basis":"not_accessed","locator":"","source_url":"https://example.org/paper","rationale":"The primary source was not accessed in this fixture."},"prior_exposure":{"canonical":false,"ai":false},"source_alignment":"not_accessed","ai_feedback":[]}'::jsonb $$;
create function pg_temp.external_human() returns jsonb language sql as $$ select pg_temp.assessment()||'{"article_kind":"empirical","disposition":"provisional","source_alignment":"external_source","gaps":[],"labels":[{"term":"Shaping","kind":"process","role":"focal","finding":"implemented","locator":"Methods","support":"A source passage identifying the procedure."}],"evidence":{"basis":"full_text","locator":"Methods","source_url":"https://example.org/paper","rationale":"The external full text was examined for the procedure."}}'::jsonb $$;
savepoint valid_human;
set local role authenticated;
select pg_temp.check(public.save_coding_baseline(:'task',:'binding',1,pg_temp.external_human(),gen_random_uuid())->>'phase'='baseline','source-based human affirmative coding accepted without AI reveal');
rollback to valid_human;
set local role authenticated;
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(jsonb_set(pg_temp.external_human(),'{labels,0,term}','"Reinforcement"'),'{labels,0,kind}','"principle"')::text),'22023','held codebook label cannot become affirmative');
reset role;
set local role authenticated;
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',(pg_temp.assessment()||'{"user_id":"forged"}')::text),'22023','forged assessment identity denied');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',(pg_temp.assessment()||'{"article_kind":null}')::text),'22023','null enums fail closed');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{source_alignment}','"packet_text"')::text),'22023','packet alignment denied when source text not authorized');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{article_kind}','"empirical"')::text),'22023','source-limited human cannot settle empirical kind');
select public.save_coding_baseline(:'task',:'binding',1,pg_temp.assessment(),'30000000-0000-0000-0000-000000000081') as baseline \gset
select pg_temp.check(public.save_coding_baseline(:'task',:'binding',1,pg_temp.assessment(),'30000000-0000-0000-0000-000000000081')=:'baseline'::jsonb,'identical baseline retry returns original receipt');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,%L)',:'task',:'binding',(pg_temp.assessment()||'{"gaps":["Changed"]}')::text,'30000000-0000-0000-0000-000000000081'),'22023','conflicting idempotency rejected');
select public.reveal_coding_ai(:'task',:'binding',1) as reveal \gset
select pg_temp.check(jsonb_array_length(:'reveal'::jsonb->'assessments')=2,'postbaseline reveal returns A/B pair');
select pg_temp.check(public.reveal_coding_ai(:'task',:'binding',1)=:'reveal'::jsonb,'reveal retry preserves original exposure timestamp');
select pg_temp.check(public.save_coding_baseline(:'task',:'binding',1,pg_temp.assessment(),'30000000-0000-0000-0000-000000000081')=:'baseline'::jsonb,'exact baseline retry after reveal returns original receipt');
select pg_temp.check(public.coding_task(:'task')->'human_assessments'->0->>'request_id'='30000000-0000-0000-0000-000000000081','only assigned user receives own replay identity');
select pg_temp.error(format('select public.save_coding_baseline(%L,null,1,%L,%L)',:'task',pg_temp.assessment()::text,'30000000-0000-0000-0000-000000000081'),'22023','null replay binding cannot pass exact receipt check');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,null,%L,%L)',:'task',:'binding',pg_temp.assessment()::text,'30000000-0000-0000-0000-000000000081'),'22023','null replay version cannot pass exact receipt check');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',pg_temp.assessment()::text),'55000','postexposure baseline frozen');
reset role;
select pg_temp.error('update catalog_private.coding_human set assessment=''{}''','55000','human baseline immutable');
select pg_temp.check((select count(*)=0 from catalog_private.reviews) and (select count(*)=0 from catalog_private.proposals) and (select version=1 from catalog_private.articles),'research records never promote canonical labels/signoffs');
select pg_temp.check(not(public.catalog_article('20000000-0000-0000-0000-000000000081') ?| array['assessments','coding_tasks','binding_key','source_text']),'public article does not expose research state');
select pg_temp.error($q$select catalog_private.coding_no_local_paths('{"gaps":["/Users/private/source.pdf"]}')$q$,'22023','SQL also rejects original local filesystem pointers');
-- Exact owner replay idempotent, source/method/citation conflicts atomic.
select jsonb_build_object('schema_version',1,'items',jsonb_agg(payload))::text as original_import from catalog_private.coding_items \gset
select pg_temp.check((catalog_private.import_coding(:'original_import')->>'items_inserted')='0','exact owner import skips immutable originals');
select pg_temp.error(format('select catalog_private.import_coding(%L)',jsonb_set(:'original_import'::jsonb,'{items,0,citation,title}','"Different title"')::text),'40001','citation mismatch import rejected');
select pg_temp.error(format('select catalog_private.import_coding(%L)',jsonb_set(:'original_import'::jsonb,'{items,0,method_bytes,protocol}','"Changed protocol"')::text),'22023','method payload mismatch rejected');
select pg_temp.error(format('select catalog_private.import_coding(%L)',jsonb_set(:'original_import'::jsonb,'{items,0,source,text}','"Unlicensed private body"')::text),'22023','unlicensed text import rejected');
select pg_temp.error(format('select catalog_private.import_coding(%L)',(:'original_import'::jsonb||jsonb_build_object('items',(:'original_import'::jsonb->'items')||(:'original_import'::jsonb->'items')))::text),'23505','duplicate manifest rolls back');
-- 1,005 superseded synthetic source versions exercise actual growing-queue
-- storage/index pagination; no scientific validity is inferred from these fixtures.
insert into catalog_private.coding_items(binding_key,article_id,article_version,payload,current,manifest_hash)
 select catalog_private.coding_sha('pagination-fixture-'||n),article_id,article_version,payload,false,manifest_hash
 from catalog_private.coding_items cross join generate_series(1,1005) n where current;
insert into catalog_private.coding_tasks(binding_key,user_id)
 select binding_key,'10000000-0000-0000-0000-000000000081' from catalog_private.coding_items where not current;
set local role authenticated;
select pg_temp.error('select public.coding_tasks(null,0)','22023','queue rejects zero limit');
select pg_temp.error('select public.coding_tasks(null,101)','22023','queue rejects oversized limit');
do $$declare page jsonb; cursor_id uuid; ids uuid[]:='{}'; id uuid; pages integer:=0; last_id uuid;
begin
 loop
  page:=public.coding_tasks(cursor_id,100); pages:=pages+1;
  if jsonb_array_length(page->'tasks')>100 or (page->>'total')::int<>1006 then raise exception 'Unbounded or incorrect queue'; end if;
  for id in select (value->>'id')::uuid from jsonb_array_elements(page->'tasks') loop
   if id=any(ids) then raise exception 'Repeated paginated task'; end if;ids:=array_append(ids,id);last_id:=id;
  end loop;
  cursor_id:=(page->>'next_cursor')::uuid;exit when cursor_id is null;
  if pages>20 then raise exception 'Cursor did not terminate';end if;
 end loop;
 if cardinality(ids)<>1006 or pages<>11 then raise exception 'Some assigned/superseded tasks unreachable';end if;
 if public.coding_tasks(last_id,100)->'tasks'<>'[]' or public.coding_tasks(last_id,100)->'next_cursor'<>'null' then raise exception 'Terminal cursor not empty';end if;
 raise notice 'PASS: all 1006 assigned/current/historical tasks reached in 11 bounded pages';
end $$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000082"}',true);
select pg_temp.error(format('select public.coding_tasks(%L,100)',:'task'),'42501','cross-user paging cursor denied');
reset role;
rollback;
