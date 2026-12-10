\set ON_ERROR_STOP on
begin;
create function pg_temp.hcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.herror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
-- Use a current item whose AI labels exist and whose source tier permits labels.
select ci.binding_key as binding,ci.article_version as version from catalog_private.coding_items ci join catalog_private.coding_ai a on a.binding_key=ci.binding_key and a.pass='A'
 where ci.current and coalesce(ci.payload->'source'->>'tier','') not in ('stored_abstract','title_only','unavailable') and a.review_bytes::jsonb->>'article_kind' in ('empirical','simulation','mixed')
 order by ci.binding_key limit 1 \gset
select (select k.key from jsonb_each((payload->'method_bytes'->>'codebook')::jsonb->'labels') k where k.value->>'unresolved_boundary'='true' and (payload->'method_bytes'->>'vocabulary')::jsonb ? k.key order by k.key limit 1) as held_term
 from catalog_private.coding_items where binding_key=:'binding' \gset
select pg_temp.hcheck(:'held_term' is not null and :'held_term'<>'','fixture vocabulary contains a held term');
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals
 from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
select (:'vals'::jsonb || jsonb_build_object('labels',(:'vals'::jsonb->'labels') || to_jsonb(:'held_term'::text)))::text as held_vals \gset
insert into auth.users(id,email) values('10000000-0000-0000-0000-000000000099','held-reviewer@example.test');
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000099"}',true);
select public.claim_validation_task()->>'id' as task \gset
select pg_temp.herror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||'{"labels":["Not A Vocabulary Term"]}')::text),'22023','unknown terms are still rejected');
savepoint plain;
select public.save_validation_decision(:'task',:'binding',:version,:'vals','save',gen_random_uuid()) as plain \gset
reset role;
select pg_temp.hcheck((select not (assessment ? 'held_terms') from catalog_private.validation_assessments where id=(:'plain'::jsonb->>'id')::uuid),'saves without held terms are unchanged');
set local role authenticated;
rollback to plain;
select public.save_validation_decision(:'task',:'binding',:version,:'held_vals'::jsonb,'save','40000000-0000-0000-0000-000000000099') as held \gset
reset role;
select pg_temp.hcheck((select not (assessment ? 'held_terms') from catalog_private.validation_assessments where id=(:'held'::jsonb->>'id')::uuid),'held term accepted with no marker');
select pg_temp.hcheck((select outcome='changed' from catalog_private.validation_assessments where id=(:'held'::jsonb->>'id')::uuid),'adding a held term counts as a change');
select pg_temp.hcheck((select exists(select 1 from jsonb_array_elements(assessment->'labels') l where l->>'term'=:'held_term') from catalog_private.validation_assessments where id=(:'held'::jsonb->>'id')::uuid),'held term is saved as a label');
set local role authenticated;
select pg_temp.hcheck(public.save_validation_decision(:'task',:'binding',:version,:'held_vals'::jsonb,'save','40000000-0000-0000-0000-000000000099')=:'held'::jsonb,'exact retry returns the same receipt');
reset role;
rollback;
