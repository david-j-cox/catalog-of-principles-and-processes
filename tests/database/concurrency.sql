\set ON_ERROR_STOP on
-- Committed fixtures are required for separate sessions; use a disposable database.
begin;
create schema catalog_test;
grant usage on schema catalog_test to authenticated;
create function catalog_test.assert(p_ok boolean,p_label text) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'FAIL: %',p_label; end if;
  raise notice 'PASS: %',p_label;
end $$;
create function catalog_test.login(p_user integer) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub','40000000-0000-0000-0000-'||lpad(p_user::text,12,'0'))::text,true);
$$;
create function catalog_test.submit(p_user integer,p_article integer,p_request integer,
  p_kind text default 'review',p_outcome text default 'agree') returns jsonb language plpgsql as $$
begin
  perform catalog_test.login(p_user);
  return public.submit_proposal(('50000000-0000-0000-0000-'||lpad(p_article::text,12,'0'))::uuid,1,p_kind,
    case when p_kind='edit' then jsonb_build_object('pages',p_request::text) else '{}'::jsonb end,
    '{"basis":"full_text","locator":"p. 1","source_url":"https://example.org/race","rationale":"Inspected source"}',
    case when p_kind='review' then p_outcome else null end,
    ('60000000-0000-0000-0000-'||lpad(p_request::text,12,'0'))::uuid);
end $$;
insert into auth.users(id) select ('40000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid from generate_series(1,12) n;
insert into catalog_private.moderators(user_id) values
  ('40000000-0000-0000-0000-000000000010'),('40000000-0000-0000-0000-000000000011');
select catalog_private.seed_catalog(jsonb_agg(jsonb_build_object(
  'id','50000000-0000-0000-0000-'||lpad(n::text,12,'0'),'title','Concurrency article '||n,
  'authors','[]'::jsonb,'journal','JEAB','year',2026,'url','https://example.org/race','pages','original')))
  from generate_series(1,8) n;
set local role authenticated;
select catalog_test.submit(2,4,40,'edit');
select catalog_test.submit(2,5,50,'edit');
select catalog_test.submit(3,5,51);
select catalog_test.submit(3,6,60);
select catalog_test.submit(2,7,70,'edit');
select catalog_test.submit(3,7,71,'edit');
select catalog_test.login(4);
select public.submit_proposal(null,null,'new',
  '{"title":"First concurrent new article","authors":[],"journal":"BP","year":2026,"url":"https://doi.org/10.9999/shared-new"}',
  '{"basis":"metadata","locator":"","source_url":"https://doi.org/10.9999/shared-new","rationale":"Checked citation metadata."}',null,
  '60000000-0000-0000-0000-000000000080');
select catalog_test.login(5);
select public.submit_proposal(null,null,'new',
  '{"title":"Second concurrent new article","authors":[],"journal":"JEAB","year":2025,"url":"https://dx.doi.org/10.9999/SHARED-NEW"}',
  '{"basis":"metadata","locator":"","source_url":"https://doi.org/10.9999/shared-new","rationale":"Checked citation metadata."}',null,
  '60000000-0000-0000-0000-000000000081');
reset role;
insert into catalog_private.proposals(user_id,request_id,kind,patch,evidence)
  select '40000000-0000-0000-0000-000000000012',gen_random_uuid(),'new',
    jsonb_build_object('title','Quota race fixture '||n,'authors','[]'::jsonb,'year',2026,'journal','BP','url','https://example.org/quota/'||n),
    '{"basis":"metadata","locator":"","source_url":"https://example.org/quota","rationale":"Quota test fixture."}'
    from generate_series(1,29) n;
commit;
