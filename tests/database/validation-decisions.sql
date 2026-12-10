\set ON_ERROR_STOP on
begin;
create function pg_temp.qcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.qerror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected %, got %: %',label,state,got,sqlerrm;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % no error',label;end $$;
select binding_key as binding,article_id as article,article_version as version from catalog_private.coding_items where current limit 1 \gset
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
select pg_temp.qcheck(not has_function_privilege('anon','public.save_validation_decision(uuid,text,integer,jsonb,text,uuid)','EXECUTE'),'anonymous cannot quick save');
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000081"}',true);
select public.claim_validation_task()->>'id' as task \gset
select pg_temp.qerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',repeat('0',64),:version,:'vals'),'40001','changed binding denied');
select pg_temp.qerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||'{"source_access":"full_text"}')::text),'22023','caller cannot fabricate source inspection');
select pg_temp.qerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||'{"labels":["Made up label"]}')::text),'22023','unknown label rejected');
select pg_temp.qerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||'{"notes":null}')::text),'22023','null notes rejected');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000082"}',true);
select pg_temp.qerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,:'vals'),'42501','other user denied');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000081"}',true);
savepoint choices;
select pg_temp.qcheck(public.save_validation_decision(:'task',:'binding',:version,'{"labels":[],"article_kind":"undetermined","notes":""}','insufficient',gen_random_uuid())->>'outcome'='insufficient','one-click unavailable records no labels');
rollback to choices;
select pg_temp.qcheck(public.save_validation_decision(:'task',:'binding',:version,:'vals'::jsonb||'{"labels":[],"article_kind":"other"}','save',gen_random_uuid())->>'outcome'='changed','edits saved separately');
rollback to choices;
select public.save_validation_decision(:'task',:'binding',:version,:'vals','save','40000000-0000-0000-0000-000000000090') as receipt \gset
select pg_temp.qcheck(:'receipt'::jsonb->>'workflow'='quick_validation_v1' and :'receipt'::jsonb->>'outcome'='confirmed','prefilled values confirmed without questionnaire');
select pg_temp.qcheck(public.save_validation_decision(:'task',:'binding',:version,:'vals','save','40000000-0000-0000-0000-000000000090')=:'receipt'::jsonb,'exact retry identical');
select pg_temp.qcheck(public.validation_stats()->>'completed'='1','one contribution only');
select pg_temp.qcheck(public.validation_task(:'task')->'saved'->'assessment'->>'source_access'='not_reported' and not(public.validation_task(:'task')->'saved'->'assessment' ?| array['evidence','ai_feedback','inspected_coverage']),'no invented scientific evidence or A/B feedback');
select pg_temp.qerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,:'vals'),'23505','repeat save cannot inflate credit');
reset role;
update catalog_private.validation_pool set enabled=false where binding_key=:'binding';
set local role authenticated;
select pg_temp.qcheck(public.validation_task(:'task')->>'access_withdrawn'='true' and public.validation_task(:'task')->'saved'->>'workflow'='quick_validation_v1','withdrawal preserves quick history only');
select pg_temp.qcheck(public.save_validation_decision(:'task',:'binding',:version,:'vals','save','40000000-0000-0000-0000-000000000090')=:'receipt'::jsonb,'withdrawn exact retry safe');
select pg_temp.qerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,:'vals'),'40001','new write after withdrawal denied');
reset role;
rollback;
