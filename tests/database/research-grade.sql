\set ON_ERROR_STOP on
begin;
create function pg_temp.rcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
select ci.binding_key as binding,ci.article_id as article,ci.article_version as version from catalog_private.coding_items ci join catalog_private.coding_ai a on a.binding_key=ci.binding_key and a.pass='A'
 where ci.current and coalesce(ci.payload->'source'->>'tier','') not in ('stored_abstract','title_only','unavailable') and jsonb_array_length(a.review_bytes::jsonb->'labels')>=1 order by ci.binding_key limit 1 \gset
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals,
 a.review_bytes::jsonb->'labels' as ai_labels
 from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
-- A different label set: the same labels plus one more vocabulary term.
select (:'vals'::jsonb || jsonb_build_object('labels',(:'vals'::jsonb->'labels') || to_jsonb((select k from jsonb_object_keys((payload->'method_bytes'->>'vocabulary')::jsonb) k
  where not (:'vals'::jsonb->'labels') ? k order by k limit 1))))::text as fewer
 from catalog_private.coding_items where binding_key=:'binding' \gset
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000d1','rg1@example.test'),('10000000-0000-0000-0000-0000000000d2','rg2@example.test'),('10000000-0000-0000-0000-0000000000d3','rg3@example.test');
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000d1"}',true);
select public.claim_validation_task()->>'id' as t1 \gset
select public.save_validation_decision(:'t1',:'binding',:version,:'vals','save',gen_random_uuid());
set local role anon;
select pg_temp.rcheck(not (public.review_map_research_grade() @> jsonb_build_array(:'article'::text)),'one review is not Research Grade');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000d2"}',true);
select public.claim_validation_task()->>'id' as t2 \gset
select public.save_validation_decision(:'t2',:'binding',:version,:'fewer','save',gen_random_uuid());
set local role anon;
select pg_temp.rcheck(not (public.review_map_research_grade() @> jsonb_build_array(:'article'::text)),'two reviews with different labels are not Research Grade');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000d3"}',true);
select public.claim_validation_task()->>'id' as t3 \gset
select public.save_validation_decision(:'t3',:'binding',:version,(:'vals'::jsonb||'{"article_kind":"mixed","notes":"different type and a note"}')::text::jsonb,'save',gen_random_uuid());
set local role anon;
select pg_temp.rcheck(public.review_map_research_grade() @> jsonb_build_array(:'article'::text),'two people with identical label sets make it Research Grade (type and notes ignored)');
reset role;
update catalog_private.articles set excluded=true where id=:'article';
set local role anon;
select pg_temp.rcheck(not (public.review_map_research_grade() @> jsonb_build_array(:'article'::text)),'excluded articles are not listed');
reset role;
rollback;
