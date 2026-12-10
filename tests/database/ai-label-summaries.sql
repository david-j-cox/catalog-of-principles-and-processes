\set ON_ERROR_STOP on
begin;
create function pg_temp.acheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.aerror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select ci.binding_key as binding,ci.article_id as article,ci.article_version as version from catalog_private.coding_items ci join catalog_private.coding_ai a on a.binding_key=ci.binding_key and a.pass='A'
 where ci.current and coalesce(ci.payload->'source'->>'tier','') not in ('stored_abstract','title_only','unavailable') order by ci.binding_key limit 1 \gset
insert into catalog_private.articles(data) values('{"title":"Fixture article with one AI pass"}') returning id as other \gset
insert into catalog_private.ai_label_summaries(article_id,pass,labels,article_kind,review_hash) values
 (:'article','A','[{"term":"Shaping","kind":"process"}]','empirical',repeat('a',64)),
 (:'article','B','[{"term":"Shaping","kind":"process"},{"term":"Delay","kind":"measure"}]','empirical',repeat('b',64)),
 (:'other','A','[]','review',repeat('c',64));
select pg_temp.acheck((select relrowsecurity from pg_class where oid='catalog_private.ai_label_summaries'::regclass),'summary table has row security');
select pg_temp.acheck(not has_table_privilege('anon','catalog_private.ai_label_summaries','SELECT') and not has_table_privilege('authenticated','catalog_private.ai_label_summaries','SELECT'),'no direct table access');
select pg_temp.aerror(format('insert into catalog_private.ai_label_summaries(article_id,pass,labels,review_hash) values(%L,''C'',''[]'',%L)',:'article',repeat('d',64)),'23514','only passes A and B');
set local role anon;
select pg_temp.acheck(public.review_map_ai() @> jsonb_build_array(:'article'::text),'article with both passes is listed');
select pg_temp.acheck(not (public.review_map_ai() @> jsonb_build_array(:'other'::text)),'article with only one pass is not listed');
select pg_temp.acheck(public.article_ai_labels(:'article')->'B'->'labels' @> '[{"term":"Delay","kind":"measure"}]' and public.article_ai_labels(:'article')->'A'->>'article_kind'='empirical','AI labels returned per pass');
select pg_temp.acheck(public.article_ai_labels(gen_random_uuid()) is null,'unknown article returns null');
select pg_temp.acheck(public.review_map_reviewers()->>:'article' is null,'no reviewers yet');
reset role;
update catalog_private.articles set excluded=true where id=:'article';
set local role anon;
select pg_temp.acheck(not (public.review_map_ai() @> jsonb_build_array(:'article'::text)) and public.article_ai_labels(:'article') is null,'excluded articles are hidden');
reset role;
update catalog_private.articles set excluded=false where id=:'article';
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000a1','map-reviewer@example.test');
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000a1"}',true);
select public.claim_validation_task()->>'id' as task \gset
select public.save_validation_decision(:'task',:'binding',:version,:'vals','save',gen_random_uuid());
set local role anon;
select pg_temp.acheck((public.review_map_reviewers()->>:'article')::int=1,'saved review counted live');
select pg_temp.acheck(public.review_map_reviewers()::text !~* '@|10000000-0000-0000-0000-0000000000a1','reviewer counts contain no identities');
reset role;
rollback;
