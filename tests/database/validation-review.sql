\set ON_ERROR_STOP on
begin;
create function pg_temp.vcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.verror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected %, got %: %',label,state,got,sqlerrm;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % no error',label;end $$;
select binding_key as binding,article_id as article from catalog_private.coding_items where current \gset
select id as coding_task from catalog_private.coding_tasks where user_id='10000000-0000-0000-0000-000000000081' \gset
select pg_temp.vcheck((select count(*)=4 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog_private' and c.relname in ('validation_pool','validation_tasks','validation_assessments','validation_exposures')),'validation private tables all have RLS');
select pg_temp.vcheck((select bool_and(not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='catalog_private'),'browser roles cannot execute validation helpers');
set local role anon;
select pg_temp.verror('select public.claim_validation_task()','42501','anon cannot claim');
select pg_temp.verror('select public.validation_stats()','42501','anon cannot read private credit');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000083"}',true);
select pg_temp.verror('select public.claim_validation_task()','42501','anonymous Auth account rejected');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000081"}',true);
select pg_temp.vcheck(public.claim_validation_task() is null,'pool empty by default despite imported AI');
select pg_temp.verror('select * from catalog_private.validation_pool','42501','client cannot enumerate private pool');
reset role;
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true);
set local role authenticated;
select public.claim_validation_task() as task_json \gset
select :'task_json'::jsonb->>'id' as task \gset
select pg_temp.vcheck(public.claim_validation_task()->>'id'=:'task','concurrent-tab resume returns same unfinished task');
select pg_temp.vcheck(public.validation_task(:'task')->>'id'=:'task','owned task readable');
select pg_temp.vcheck(jsonb_array_length(:'task_json'::jsonb->'ai_assessments')=2 and not(:'task_json'::jsonb->'ai_assessments'->0 ?| array['review_bytes','thread_id','reviewer_id','assignment']) and not(:'task_json'::jsonb->'source' ? 'text'),'scientific-only AI and source-rights projection');
select pg_temp.vcheck(public.coding_task(:'coding_task')->>'known_ai_exposure'='true','validation exposure visible in assigned task');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000082"}',true);
select pg_temp.verror(format('select public.validation_task(%L)',:'task'),'42501','cross-user validation task denied');
select pg_temp.verror(format('select public.save_validation_assessment(%L,%L,1,''A'',''{}'',gen_random_uuid())',:'task',:'binding'),'42501','cross-user save denied');
reset role;
create function pg_temp.vassessment() returns jsonb language sql security definer set search_path='' as $$
 select catalog_private.validation_science(a.review_bytes::jsonb)||jsonb_build_object(
 'inspected_coverage','Human personally examined Methods for this test fixture.',
 'source_alignment','external_source','prior_exposure',jsonb_build_object('canonical',false,'ai',true),
 'evidence',jsonb_build_object('basis','full_text','locator','Methods','source_url','https://example.org/paper','rationale','Human examined the actual external full text in this synthetic fixture.'),
 'ai_feedback',(select jsonb_agg(jsonb_build_object('pass',r.pass,'review_hash',r.review_hash,'outcome','agree','rationale','The personally inspected source supports this AI assessment.') order by r.pass) from catalog_private.coding_ai r where r.binding_key=a.binding_key))
 from catalog_private.coding_ai a join catalog_private.coding_items i on i.binding_key=a.binding_key where i.current and a.pass='A' limit 1
$$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000081"}',true);
select pg_temp.verror(format('select public.save_validation_assessment(%L,%L,2,''A'',pg_temp.vassessment(),gen_random_uuid())',:'task',:'binding'),'40001','stale article version rejected');
select pg_temp.verror(format('select public.save_validation_assessment(%L,%L,1,''A'',%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.vassessment(),'{prior_exposure,ai}','false')::text),'22023','AI-first assessment cannot claim blind exposure');
select pg_temp.verror(format('select public.save_validation_assessment(%L,%L,1,''A'',%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.vassessment(),'{ai_feedback,0,review_hash}',to_jsonb(repeat('0',64)))::text),'22023','feedback must target current pinned AI hash');
savepoint baseline_trial;
select pg_temp.verror(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'coding_task',:'binding',(jsonb_set(pg_temp.vassessment(),'{prior_exposure,ai}','false')||'{"ai_feedback":[]}'::jsonb)::text),'PT409','known validation exposure cannot be mislabeled independent baseline');
select pg_temp.vcheck(public.save_coding_baseline(:'coding_task',:'binding',1,pg_temp.vassessment()||'{"ai_feedback":[]}'::jsonb,gen_random_uuid())->>'phase'='baseline','truthfully exposed baseline remains explicitly recorded');
rollback to baseline_trial;
savepoint outcome_trial;
select pg_temp.vcheck(public.save_validation_assessment(:'task',:'binding',1,'A',pg_temp.vassessment()||'{"gaps":["A source-based correction to the AI gap statement."]}'::jsonb,gen_random_uuid())->>'outcome'='changed','scientific correction counted as changed');
rollback to outcome_trial;
select pg_temp.vcheck(public.save_validation_assessment(:'task',:'binding',1,'A',pg_temp.vassessment()||'{"labels":[],"candidates":[],"article_kind":"undetermined","disposition":"insufficient_source","source_alignment":"not_accessed","gaps":["Could not access source"],"empty_reasons":{"processes":"No source","principles":"No source","other_tags":"No source"},"evidence":{"basis":"not_accessed","locator":"","source_url":"https://example.org/paper","rationale":"The primary article could not be accessed by this human reviewer."}}'::jsonb,gen_random_uuid())->>'outcome'='insufficient','source-access review gets explicit insufficient outcome');
rollback to outcome_trial;
select pg_temp.vassessment() as human_assessment \gset
select public.save_validation_assessment(:'task',:'binding',1,'A',pg_temp.vassessment(),'40000000-0000-0000-0000-000000000081') as receipt \gset
select pg_temp.vcheck(:'receipt'::jsonb->>'outcome'='confirmed','six science fields confirm despite different human source/coverage');
select pg_temp.vcheck(public.save_validation_assessment(:'task',:'binding',1,'A',pg_temp.vassessment(),'40000000-0000-0000-0000-000000000081')=:'receipt'::jsonb,'exact retry returns identical receipt');
select pg_temp.vcheck(public.validation_stats()='{"completed":1,"confirmed":1,"changed":0,"insufficient":0,"articles":1}'::jsonb,'credit server counted once');
select pg_temp.verror(format('select public.save_validation_assessment(%L,%L,1,''B'',pg_temp.vassessment(),%L)',:'task',:'binding','40000000-0000-0000-0000-000000000081'),'22023','request cannot replay a different base pass');
select pg_temp.verror(format('select public.save_validation_assessment(%L,%L,1,''A'',pg_temp.vassessment(),gen_random_uuid())',:'task',:'binding'),'23505','new request cannot inflate credit');
select pg_temp.vcheck(public.claim_validation_task() is null,'completed item not reassigned to same user');
select public.update_catalog_profile('Validation Student',true);
reset role;
select pg_temp.vcheck((select count(*)=1 from jsonb_array_elements(public.catalog_contributors()) c where c->>'display_name'='Validation Student' and c->>'validations'='1' and c->>'score'='0'),'validation-only opt-in contributor credited separately from accepted proposals');
select pg_temp.vcheck((select bool_and((c->>'id')::uuid<>'10000000-0000-0000-0000-000000000081'::uuid) from jsonb_array_elements(public.catalog_contributors()) c),'public credit uses separate public identity');
set local role authenticated;
select public.update_catalog_profile('',false);
select pg_temp.vcheck(public.validation_stats()->>'completed'='1','opting out preserves personal credit');
reset role;
select pg_temp.vcheck(public.catalog_contributors()='[]'::jsonb,'opting out removes public validation attribution');
update catalog_private.validation_pool set enabled=false where binding_key=:'binding';
set local role authenticated;
select pg_temp.vcheck(public.validation_task(:'task')->>'access_withdrawn'='true' and not(public.validation_task(:'task') ?| array['citation','source','method','ai_assessments','bindings']),'withdrawn pool withholds source AI and citation through old task URLs');
select pg_temp.vcheck(public.validation_task(:'task')->'saved'->>'id'=:'receipt'::jsonb->>'id' and public.validation_task(:'task')->'saved'->'assessment'=:'human_assessment'::jsonb,'withdrawal preserves only own saved assessment and receipt');
select pg_temp.vcheck(public.validation_stats()->>'completed'='1','withdrawal retains account credit');
select pg_temp.verror(format('select public.save_validation_assessment(%L,%L,1,''A'',pg_temp.vassessment(),gen_random_uuid())',:'task',:'binding'),'40001','withdrawn pool rejects new writes');
reset role;
update catalog_private.validation_pool set enabled=true where binding_key=:'binding';
update catalog_private.articles set excluded=true where id=:'article';
set local role authenticated;
select pg_temp.vcheck(public.validation_task(:'task')->>'access_withdrawn'='true' and not(public.validation_task(:'task') ? 'ai_assessments'),'article exclusion also withdraws old task content');
reset role;
update catalog_private.articles set excluded=false where id=:'article';
select pg_temp.vcheck((select count(*)=0 from catalog_private.proposals) and (select count(*)=0 from catalog_private.reviews),'validation never publishes canonical approvals');
select pg_temp.verror('update catalog_private.validation_assessments set outcome=''changed''','55000','validation judgments immutable');
update catalog_private.coding_items set current=false where binding_key=:'binding';
set local role authenticated;
select pg_temp.vcheck(public.validation_task(:'task')->>'stale'='true','history reports superseded bindings');
select pg_temp.vcheck(public.save_validation_assessment(:'task',:'binding',1,'A',:'human_assessment'::jsonb,'40000000-0000-0000-0000-000000000081')=:'receipt'::jsonb,'historical exact retry cannot earn extra credit');
reset role;
rollback;
