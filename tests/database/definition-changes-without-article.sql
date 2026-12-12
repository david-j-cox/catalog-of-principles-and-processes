\set ON_ERROR_STOP on
begin;
create function pg_temp.dcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.derror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select (select k from jsonb_object_keys((payload->'method_bytes'->>'vocabulary')::jsonb) k limit 1) as term from catalog_private.coding_items where current order by binding_key limit 1 \gset
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000c1','terms-page@example.test');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000c1"}',true);
select public.propose_definition_change(:'term','The definition leaves out a common use of this term.','',null,'40000000-0000-0000-0000-0000000000c1') as made \gset
select pg_temp.dcheck(:'made'::jsonb->>'term'=:'term' and :'made'::jsonb->>'article_title' is null,'suggestion without an article is accepted');
select pg_temp.dcheck(public.propose_definition_change(:'term','The definition leaves out a common use of this term.','',null,'40000000-0000-0000-0000-0000000000c1')=:'made'::jsonb,'exact retry returns the same suggestion');
select pg_temp.dcheck(public.propose_definition_change('Schedule: Random Time','The cycle length should be stated explicitly here.','',null,gen_random_uuid())->>'kind'='process','added terms may be disputed from the Terms page');
select pg_temp.dcheck(public.propose_definition_change('apparatus','The type description should mention operant chambers.','',null,gen_random_uuid())->>'kind'='apparatus','label types may be disputed from the Terms page');
select pg_temp.derror('select public.propose_definition_change(''Not A Term'',''This term does not exist in the vocabulary.'','''',null,gen_random_uuid())','22023','unknown subjects rejected');
select pg_temp.derror(format('select public.propose_definition_change(%L,''Second pending suggestion for the same term.'','''',null,gen_random_uuid())',:'term'),'23505','one pending suggestion per person per term');
reset role;
select pg_temp.dcheck((select task_id is null and article_id is null and proposal_type='definition_change' from catalog_private.term_proposals where request_id='40000000-0000-0000-0000-0000000000c1'),'stored with no task or article');
set local role anon;
select pg_temp.derror(format('select public.propose_definition_change(%L,''Anonymous suggestions are not allowed here.'','''',null,gen_random_uuid())',:'term'),'42501','signed-out users cannot suggest');
reset role;
rollback;
