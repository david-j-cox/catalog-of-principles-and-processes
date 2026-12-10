\set ON_ERROR_STOP on
-- Disposable synthetic source-limited article, actual private RPCs/auth stubs.
begin;
create function pg_temp.check(p boolean,label text) returns void language plpgsql as $$begin if p is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
create function pg_temp.error(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected %, got %: %',label,state,got,sqlerrm;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % no error',label;end$$;
create function pg_temp.assessment() returns jsonb language sql as $$select '{"labels":[],"candidates":[],"article_kind":"undetermined","disposition":"insufficient_source","empty_reasons":{"processes":"No source accessed","principles":"No source accessed","other_tags":"No source accessed"},"gaps":["No source URL or DOI recorded"],"inspected_coverage":"Citation metadata only; source not accessed","evidence":{"basis":"not_accessed","locator":"","source_url":null,"rationale":"No actual source URL or DOI was recorded, so no source was accessed."},"prior_exposure":{"canonical":false,"ai":false},"source_alignment":"not_accessed","ai_feedback":[]}'::jsonb$$;
select t.id as task,i.binding_key as binding from catalog_private.coding_tasks t join catalog_private.coding_items i on i.binding_key=t.binding_key where i.article_id='20000000-0000-0000-0000-000000000082' and t.user_id='10000000-0000-0000-0000-000000000081' \gset
-- The global evidence helper remains strict: no exception for public contributions.
select pg_temp.error(format('select catalog_private.validate_evidence(%L,''review'',''insufficient'')',pg_temp.assessment()->'evidence'),'22023','public contribution evidence still rejects null URL');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000082"}',true);
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',pg_temp.assessment()),'42501','no-link exception cannot bypass assigned ownership');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000081"}',true);
savepoint metadata_case;
select pg_temp.check(public.save_coding_baseline(:'task',:'binding',1,jsonb_set(pg_temp.assessment(),'{evidence,basis}','"metadata"'),gen_random_uuid())->>'phase'='baseline','unlinked metadata-only assessment saves without invented URL');
rollback to metadata_case;
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{evidence,source_url}','""')),'22023','empty string is not explicit unavailable URL');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{evidence,basis}','"full_text"')),'22023','null URL cannot claim full text');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{evidence,basis}','"abstract"')),'22023','null URL cannot claim abstract access');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{source_alignment}','"external_source"')),'22023','null URL cannot claim external source alignment');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{candidates}','["Shaping"]')),'22023','null URL cannot introduce tag candidates');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{article_kind}','"empirical"')),'22023','null URL cannot settle article kind');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{disposition}','"provisional"')),'22023','null URL requires insufficient source');
select pg_temp.error(format('select public.save_coding_baseline(%L,%L,1,%L,gen_random_uuid())',:'task',:'binding',jsonb_set(pg_temp.assessment(),'{evidence,rationale}',to_jsonb(repeat('界',9000)))),'22023','private null exception preserves evidence byte limit');
select public.save_coding_baseline(:'task',:'binding',1,pg_temp.assessment(),'30000000-0000-0000-0000-000000000092') as receipt \gset
select pg_temp.check(public.coding_task(:'task')->'human_assessments'->0->'assessment'->'evidence'->'source_url'='null'::jsonb,'saved own history retains actual null');
select pg_temp.check(public.save_coding_baseline(:'task',:'binding',1,pg_temp.assessment(),'30000000-0000-0000-0000-000000000092')=:'receipt'::jsonb,'null-bearing assessment exact retry preserves original receipt');
select public.reveal_coding_ai(:'task',:'binding',1) as revealed \gset
select pg_temp.check(public.save_coding_assisted(:'task',:'binding',1,jsonb_set(jsonb_set(pg_temp.assessment(),'{prior_exposure,ai}','true'),'{ai_feedback}',(select jsonb_agg(jsonb_build_object('pass',x->>'pass','review_hash',x->>'review_hash','outcome','insufficient','rationale','No source URL is recorded; the source could not be accessed.')) from jsonb_array_elements(:'revealed'::jsonb->'assessments')x)),gen_random_uuid())->>'phase'='assisted','separate assisted insufficient-source assessment can also preserve null');
reset role;
-- Exercise the pinned-context checks independently, not a client-supplied context.
do $$declare i catalog_private.coding_items;modified catalog_private.coding_items;path text[];begin
 select * into i from catalog_private.coding_items where article_id='20000000-0000-0000-0000-000000000082';
 foreach path slice 1 in array array[array['source','url'],array['citation','url'],array['citation','doi']] loop
  modified:=i;modified.payload:=jsonb_set(i.payload,path,to_jsonb(case when path[2]='doi' then '10.1234/known' else 'https://primary.example/paper' end));
  begin perform catalog_private.coding_validate_human(pg_temp.assessment(),modified,'baseline');raise exception 'Linked context unexpectedly accepted null';exception when invalid_parameter_value then null;end;
 end loop;
 raise notice 'PASS: pinned source URL, citation URL and DOI each forbid null exception';
end$$;
rollback;
