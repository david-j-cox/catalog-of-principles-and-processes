\set ON_ERROR_STOP on
begin;
create function pg_temp.kcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.kerror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select binding_key as binding,article_version as version from catalog_private.coding_items where current limit 1 \gset
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals,
 (select l->>'term' from jsonb_array_elements(a.review_bytes::jsonb->'labels') l limit 1) as term
 from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
select (payload->'method_bytes'->>'vocabulary')::jsonb->>:'term' as vocab_kind from catalog_private.coding_items where binding_key=:'binding' \gset
select case when :'vocab_kind'='process' then 'principle' else 'process' end as other_kind \gset
insert into auth.users(id,email) values('10000000-0000-0000-0000-000000000095','kind-reviewer@example.test');
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000095"}',true);
select public.claim_validation_task()->>'id' as task \gset
select pg_temp.kcheck(:'term' is not null,'fixture has a labelled term');
select pg_temp.kerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||jsonb_build_object('kind_overrides',jsonb_build_object('Not Selected Term','process')))::text),'22023','type change must name a selected term');
select pg_temp.kerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||jsonb_build_object('kind_overrides',jsonb_build_object(:'term',:'vocab_kind')))::text),'22023','type change must differ from the vocabulary type');
select pg_temp.kerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||jsonb_build_object('kind_overrides',jsonb_build_object(:'term','widget')))::text),'22023','type change limited to the five types');
select pg_temp.kerror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,(:'vals'::jsonb||'{"kind_overrides":[]}')::text),'22023','type changes must be an object');
savepoint plain;
select public.save_validation_decision(:'task',:'binding',:version,:'vals','save',gen_random_uuid()) as plain \gset
reset role;
select pg_temp.kcheck((select outcome='confirmed' and not (assessment ? 'kind_overrides') from catalog_private.validation_assessments where id=(:'plain'::jsonb->>'id')::uuid),'save without type changes is unchanged and confirmed');
set local role authenticated;
rollback to plain;
select public.save_validation_decision(:'task',:'binding',:version,(:'vals'::jsonb||jsonb_build_object('kind_overrides',jsonb_build_object(:'term',:'other_kind')))::text::jsonb,'save','40000000-0000-0000-0000-000000000095') as moved \gset
reset role;
select pg_temp.kcheck((select outcome='changed' from catalog_private.validation_assessments where id=(:'moved'::jsonb->>'id')::uuid),'moving a term counts as a change');
select pg_temp.kcheck((select assessment->'kind_overrides'->>:'term'=:'other_kind' from catalog_private.validation_assessments where id=(:'moved'::jsonb->>'id')::uuid),'reviewer type stored separately');
select pg_temp.kcheck((select (select l->>'kind' from jsonb_array_elements(assessment->'labels') l where l->>'term'=:'term')=:'vocab_kind' from catalog_private.validation_assessments where id=(:'moved'::jsonb->>'id')::uuid),'vocabulary type kept on the label');
select pg_temp.kcheck((select (payload->'method_bytes'->>'vocabulary')::jsonb->>:'term'=:'vocab_kind' from catalog_private.coding_items where binding_key=:'binding'),'vocabulary itself unchanged');
set local role authenticated;
select pg_temp.kcheck(public.save_validation_decision(:'task',:'binding',:version,(:'vals'::jsonb||jsonb_build_object('kind_overrides',jsonb_build_object(:'term',:'other_kind')))::text::jsonb,'save','40000000-0000-0000-0000-000000000095')=:'moved'::jsonb,'exact retry with type change returns the same receipt');
reset role;
rollback;
