\set ON_ERROR_STOP on
begin;
create function pg_temp.tcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.terror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select ci.binding_key as binding,ci.article_version as version from catalog_private.coding_items ci where ci.current order by ci.binding_key limit 1 \gset
-- Simulate an article whose AI packet held only the title.
set local session_replication_role=replica; -- test setup only: bypass the immutability guard
update catalog_private.coding_items set payload=jsonb_set(payload,'{source,tier}','"title_only"') where binding_key=:'binding';
set local session_replication_role=origin;
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
update catalog_private.validation_pool set enabled=false where binding_key<>:'binding';
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000e1','thin-source@example.test');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e1"}',true);
select public.claim_validation_task()->>'id' as task \gset
select pg_temp.tcheck(public.validation_task(:'task')->'source'->>'tier'='title_only','task shows the AI evidence tier');
select pg_temp.terror(format('select public.save_validation_decision(%L,%L,%s,%L,''save'',gen_random_uuid())',:'task',:'binding',:version,'{"labels":["Shaping"],"article_kind":"review","notes":""}'),'22023','labels still need an empirical, simulation or mixed article');
select public.save_validation_decision(:'task',:'binding',:version,'{"labels":["Shaping"],"article_kind":"empirical","notes":""}','save',gen_random_uuid()) as saved \gset
reset role;
select pg_temp.tcheck((select assessment->'labels' @> '[{"term":"Shaping"}]' from catalog_private.validation_assessments where id=(:'saved'::jsonb->>'id')::uuid),'human labels saved on a title-only article');
rollback;
