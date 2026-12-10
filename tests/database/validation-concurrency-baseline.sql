\set ON_ERROR_STOP on
\set VERBOSITY verbose
begin;
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',:'user')::text,true);
select public.save_coding_baseline(:'task',:'binding',1,jsonb_set(:'human'::jsonb,'{prior_exposure,ai}','false')||'{"ai_feedback":[]}'::jsonb,gen_random_uuid());
select pg_sleep(:hold);
commit;
