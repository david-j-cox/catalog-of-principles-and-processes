\set ON_ERROR_STOP on
begin;
create function pg_temp.ucheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.uerror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select ci.binding_key as binding,ci.article_version as version,ci.payload->'method_bytes'->>'vocabulary' as pinned_vocab,ci.payload->'method_bytes'->>'codebook' as pinned_book
 from catalog_private.coding_items ci join catalog_private.coding_ai a on a.binding_key=ci.binding_key and a.pass='A'
 where ci.current and coalesce(ci.payload->'source'->>'tier','') not in ('stored_abstract','title_only','unavailable') order by ci.binding_key limit 1 \gset
select (select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l) as base_labels,
 (select l->>'term' from jsonb_array_elements(a.review_bytes::jsonb->'labels') l where l->>'kind'<>'apparatus' limit 1) as term
 from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
select pg_temp.ucheck(:'term' is not null,'fixture has a labelled term');
select pg_temp.ucheck((select relrowsecurity from pg_class where oid='catalog_private.vocabulary_updates'::regclass) and (select relrowsecurity from pg_class where oid='catalog_private.kind_rule_updates'::regclass),'update tables have row security');
select pg_temp.ucheck(not has_table_privilege('anon','catalog_private.vocabulary_updates','SELECT') and not has_table_privilege('authenticated','catalog_private.vocabulary_updates','SELECT'),'no direct access to vocabulary updates');
select pg_temp.ucheck(not has_function_privilege('authenticated','catalog_private.validation_task_pinned(uuid)','EXECUTE') and not has_function_privilege('anon','public.validation_task(uuid)','EXECUTE'),'pinned view is private; task view is for signed-in users');
select pg_temp.uerror('insert into catalog_private.vocabulary_updates(term,kind,reason) values(''X'',''widget'',''test'')','23514','update kinds are limited to the six types');
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000b1','vocab-reviewer@example.test');
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000b1"}',true);
select public.claim_validation_task() as claimed \gset
select :'claimed'::jsonb->>'id' as task \gset
select pg_temp.ucheck(:'claimed'::jsonb->'method'->'vocabulary'->>'Schedule: Random Ratio'='process' and :'claimed'::jsonb->'method'->'vocabulary'->>'Schedule: Random Interval'='process' and :'claimed'::jsonb->'method'->'vocabulary'->>'Schedule: Random Time'='process','claimed task lists the three random schedules');
select pg_temp.ucheck(:'claimed'::jsonb->'method'->'vocabulary'->>'T-Maze'='apparatus' and :'claimed'::jsonb->'method'->'vocabulary'->>'Water Maze'='apparatus','maze terms listed under Equipment or Apparatus');
select pg_temp.ucheck(public.validation_task(:'task')->'method'->'codebook'->'kind_rules' ? 'apparatus' and public.validation_task(:'task')->'method'->'codebook'->'kind_rules' @> coalesce(:'pinned_book'::jsonb->'kind_rules','{}'::jsonb),'task view has the new type rule and keeps the others');
select pg_temp.ucheck(public.validation_task(:'task')->'method'->'codebook'->'labels'->'Schedule: Random Interval'->>'working_definition' like 'A reinforcer becomes available%','new terms carry definitions');
select pg_temp.ucheck((select count(*) from jsonb_object_keys(public.validation_task(:'task')->'method'->'vocabulary'))=(select count(*) from jsonb_object_keys(:'pinned_vocab'::jsonb||'{"Schedule: Random Ratio":1,"Schedule: Random Interval":1,"Schedule: Random Time":1,"T-Maze":1,"Water Maze":1,"Radial-Arm Maze":1,"Elevated Plus Maze":1}'::jsonb)),'pinned terms kept; only the updates added');
select pg_temp.uerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,jsonb_build_object('labels',:'base_labels'::jsonb||'["Schedule: Made Up"]','article_kind','empirical','notes','')::text),'22023','unknown terms still rejected');
savepoint before_save;
select public.save_validation_decision(:'task',:'binding',:version,jsonb_build_object('labels',(select jsonb_agg(distinct x) from jsonb_array_elements_text(:'base_labels'::jsonb||'["Schedule: Random Ratio","T-Maze"]') x),'article_kind','empirical','notes',''),'save',gen_random_uuid()) as saved \gset
reset role;
select pg_temp.ucheck((select (select l->>'kind' from jsonb_array_elements(assessment->'labels') l where l->>'term'='Schedule: Random Ratio')='process'
 and (select l->>'kind' from jsonb_array_elements(assessment->'labels') l where l->>'term'='T-Maze')='apparatus'
 and outcome='changed' from catalog_private.validation_assessments where id=(:'saved'::jsonb->>'id')::uuid),'saved labels record the type in effect at review');
select pg_temp.ucheck((select payload->'method_bytes'->>'vocabulary'=:'pinned_vocab' and payload->'method_bytes'->>'codebook'=:'pinned_book' from catalog_private.coding_items where binding_key=:'binding'),'pinned method copy unchanged');
set local role authenticated;
rollback to before_save;
select public.save_validation_decision(:'task',:'binding',:version,jsonb_build_object('labels',:'base_labels'::jsonb,'article_kind','empirical','notes','','kind_overrides',jsonb_build_object(:'term','apparatus')),'save',gen_random_uuid()) as moved \gset
reset role;
select pg_temp.ucheck((select assessment->'kind_overrides'->>:'term'='apparatus' from catalog_private.validation_assessments where id=(:'moved'::jsonb->>'id')::uuid),'reviewer may move a term to Equipment or Apparatus');
set local role authenticated;
select pg_temp.ucheck(public.propose_term('Shuttle Box','apparatus','A two-compartment chamber used in avoidance and escape studies.','Apparatus named in many avoidance articles.',array[]::text[],:'task',gen_random_uuid())->>'kind'='apparatus','new terms may be proposed as Equipment or Apparatus');
select pg_temp.ucheck(public.propose_definition_change('apparatus','The rule should mention operant chambers explicitly.','',:'task',gen_random_uuid())->>'kind'='apparatus','the new type definition may be disputed');
select pg_temp.ucheck(public.propose_definition_change('Schedule: Random Time','The definition should state the cycle length is short.','',:'task',gen_random_uuid())->>'kind'='process','new terms may be disputed');
reset role;
rollback;
