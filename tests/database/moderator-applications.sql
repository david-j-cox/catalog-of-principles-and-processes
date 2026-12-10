\set ON_ERROR_STOP on
begin;
create function pg_temp.mcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.merror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected %, got %: %',label,state,got,sqlerrm;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % no error',label;end $$;
insert into auth.users(id,email) values('10000000-0000-0000-0000-000000000084','operator@example.test'),('10000000-0000-0000-0000-000000000085','applicant@example.test'),('10000000-0000-0000-0000-000000000086','other@example.test');
insert into catalog_private.operators(user_id) values('10000000-0000-0000-0000-000000000084');
update auth.users set raw_user_meta_data='{"role":"admin"}' where id='10000000-0000-0000-0000-000000000085';
select pg_temp.mcheck((select bool_and(c.relrowsecurity) and count(*)=3 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog_private' and c.relname in ('operators','moderator_applications','moderator_role_events')),'role/application tables have RLS');
select pg_temp.mcheck((select bool_and(not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') and not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog_private' and c.relname in ('operators','moderator_applications','moderator_role_events')),'no browser table privileges');
set local role anon;
select pg_temp.merror('select public.my_moderator_application()','42501','anonymous application read denied');
reset role;set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000085"}',true);
select pg_temp.mcheck(public.catalog_session_profile()->>'role'='contributor','user metadata cannot grant owner access');
select pg_temp.mcheck(public.my_moderator_application() is null,'new applicant starts empty');
select public.apply_to_moderate('I have source-based scientific coding and peer review experience.','40000000-0000-0000-0000-000000000085') as application \gset
select :'application'::jsonb->>'id' as application_id \gset
select pg_temp.mcheck(:'application'::jsonb->>'status'='pending' and not (:'application'::jsonb ?| array['user_id','email','request_id','decided_by']),'application submitted without identity leakage or role grant');
select pg_temp.mcheck(public.apply_to_moderate('I have source-based scientific coding and peer review experience.','40000000-0000-0000-0000-000000000085')=:'application'::jsonb,'exact duplicate application returns original');
select pg_temp.merror('select public.apply_to_moderate(''Different but sufficiently long application statement.'',gen_random_uuid())','23505','new request cannot overwrite original application');
select pg_temp.merror('select public.moderator_applications()','42501','applicant cannot enumerate applications');
select pg_temp.merror(format('select public.decide_moderator_application(%L,''approved'',''I approve myself as moderator'')',:'application_id'),'42501','applicant cannot self-appoint');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000086"}',true);
select pg_temp.mcheck(public.my_moderator_application() is null,'other accounts cannot read application');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000084"}',true);
select pg_temp.mcheck(public.catalog_session_profile()->>'role'='admin','verified operator sees admin role');
select pg_temp.mcheck(jsonb_array_length(public.moderator_applications()->'applications')=1,'operator can inspect applications');
select public.decide_moderator_application(:'application_id','approved','Relevant experience checked by the operator.') as appointed \gset
select pg_temp.mcheck(:'appointed'::jsonb->>'active'='true','operator appointment grants moderator access');
select pg_temp.mcheck(public.decide_moderator_application(:'application_id','approved','Relevant experience checked by the operator.')=:'appointed'::jsonb,'appointment replay does not duplicate or change decision');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000085"}',true);
select pg_temp.mcheck(public.catalog_session_profile()->>'role'='moderator','appointment visible in refreshed session');
select pg_temp.merror('select public.moderator_applications()','42501','moderator cannot inspect other applications');
select pg_temp.merror(format('select public.revoke_catalog_moderator(%L,''An attempted self-managed role change'')',:'application_id'),'42501','moderator cannot manage roles');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000084"}',true);
select pg_temp.mcheck(public.revoke_catalog_moderator(:'application_id','Operator removed access after review.')->>'active'='false','operator can revoke access');
select public.revoke_catalog_moderator(:'application_id','Same request repeated after lost response.');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000085"}',true);
select pg_temp.mcheck(public.catalog_session_profile()->>'role'='contributor','revocation effective on next role check');
select pg_temp.merror('select public.moderation_queue()','42501','revoked moderator cannot use moderation RPC directly');
reset role;
select pg_temp.mcheck((select count(*)=2 from catalog_private.moderator_role_events),'one appointment and one revocation audit event');
select pg_temp.merror('delete from catalog_private.moderator_role_events','55000','role audit immutable');
delete from auth.users where id='10000000-0000-0000-0000-000000000085';
select pg_temp.mcheck(not exists(select 1 from catalog_private.moderator_applications where id=:'application_id'::uuid) and (select count(*)=2 from catalog_private.moderator_role_events),'account deletion removes application details and retains private role audit');
with users as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,51) returning id)
insert into catalog_private.moderator_applications(user_id,request_id,statement) select id,gen_random_uuid(),'Synthetic pagination fixture with source-based review experience.' from users;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000084"}',true);
select public.moderator_applications() as first_page \gset
select pg_temp.mcheck(jsonb_array_length(:'first_page'::jsonb->'applications')=50 and :'first_page'::jsonb->>'next_cursor' is not null,'operator queue paginated at 50');
select pg_temp.mcheck(jsonb_array_length(public.moderator_applications((:'first_page'::jsonb->>'next_cursor')::uuid)->'applications')=1,'remaining applications reachable');
rollback;
