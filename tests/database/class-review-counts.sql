\set ON_ERROR_STOP on
begin;
create function pg_temp.ccheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
insert into catalog_private.articles(data,legacy_review_count) values('{"title":"Class-reviewed fixture"}',1) returning id as classed \gset
insert into catalog_private.articles(data,legacy_review_count,excluded) values('{"title":"Excluded class-reviewed fixture"}',1,true) returning id as hidden \gset
set local role anon;
select pg_temp.ccheck((public.review_map_reviewers()->>:'classed')::int=1,'class review counts as one human review');
select pg_temp.ccheck(public.review_map_class_reviews() @> jsonb_build_array(:'classed'::text),'class-reviewed article listed for labelling');
select pg_temp.ccheck(public.review_map_reviewers()->>:'hidden' is null and not (public.review_map_class_reviews() @> jsonb_build_array(:'hidden'::text)),'excluded articles are not counted');
reset role;
select ci.binding_key as binding,ci.article_id as article,ci.article_version as version from catalog_private.coding_items ci join catalog_private.coding_ai a on a.binding_key=ci.binding_key and a.pass='A'
 where ci.current and coalesce(ci.payload->'source'->>'tier','') not in ('stored_abstract','title_only','unavailable') order by ci.binding_key limit 1 \gset
update catalog_private.articles set legacy_review_count=1 where id=:'article';
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000c1','class-reviewer@example.test');
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000c1"}',true);
select public.claim_validation_task()->>'id' as task \gset
select public.save_validation_decision(:'task',:'binding',:version,:'vals','save',gen_random_uuid());
set local role anon;
select pg_temp.ccheck((public.review_map_reviewers()->>:'article')::int=2,'class review and a new review add up');
reset role;
rollback;
