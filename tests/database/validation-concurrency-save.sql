\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',:'user')::text,true);
select public.save_validation_assessment(:'task',:'binding',1,'A',:'human'::jsonb,'40000000-0000-0000-0000-000000000086');
select pg_sleep(:hold);
commit;
