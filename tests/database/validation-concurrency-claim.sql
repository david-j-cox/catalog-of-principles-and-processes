\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',:'user')::text,true);
select public.claim_validation_task()->>'id' as task;
select pg_sleep(:hold);
commit;
