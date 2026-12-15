\set ON_ERROR_STOP on
begin;
create function pg_temp.pcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.perror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select ci.binding_key as binding,ci.article_id as article,ci.article_version as version from catalog_private.coding_items ci join catalog_private.coding_ai a on a.binding_key=ci.binding_key and a.pass='A'
 where ci.current and coalesce(ci.payload->'source'->>'tier','') not in ('stored_abstract','title_only','unavailable') and jsonb_array_length(a.review_bytes::jsonb->'labels')>=1 order by ci.binding_key limit 1 \gset
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals,
 (select count(*) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l where l->>'kind'='process') as n_process,
 (select count(*) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l where l->>'kind'='principle') as n_principle
 from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
select (:'vals'::jsonb || jsonb_build_object('labels',(:'vals'::jsonb->'labels') || to_jsonb((select k from jsonb_object_keys((payload->'method_bytes'->>'vocabulary')::jsonb) k
  where not (:'vals'::jsonb->'labels') ? k order by k limit 1))))::text as other
 from catalog_private.coding_items where binding_key=:'binding' \gset
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000e1','cp1@example.test'),('10000000-0000-0000-0000-0000000000e2','cp2@example.test'),('10000000-0000-0000-0000-0000000000e3','cp3@example.test');
insert into catalog_private.profiles(user_id,display_name,public_credit) values('10000000-0000-0000-0000-0000000000e1','Public Reviewer',true),('10000000-0000-0000-0000-0000000000e2','Private Reviewer',false)
 on conflict(user_id) do update set display_name=excluded.display_name,public_credit=excluded.public_credit;
select public_id as pub1 from catalog_private.profiles where user_id='10000000-0000-0000-0000-0000000000e1' \gset
select public_id as pub2 from catalog_private.profiles where user_id='10000000-0000-0000-0000-0000000000e2' \gset
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;

select pg_temp.pcheck(not has_function_privilege('anon','public.my_contributor_profile()','EXECUTE') and not has_function_privilege('authenticated','catalog_private.contributor_profile_data(uuid)','EXECUTE')
 and not has_function_privilege('anon','catalog_private.contributor_profile_data(uuid)','EXECUTE'),'own profile needs sign-in; the summary function is private');
set local role anon;
select pg_temp.perror('select public.my_contributor_profile()','42501','anonymous visitors cannot read a private profile');

-- Reviewer 1 saves the AI labels.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e1"}',true);
select pg_temp.pcheck((public.my_contributor_profile()->'reviews'->>'completed')::int=0 and (public.my_contributor_profile()->>'research_grade')::int=0,'new contributor starts at zero');
select public.claim_validation_task()->>'id' as t1 \gset
select public.save_validation_decision(:'t1',:'binding',:version,:'vals','save',gen_random_uuid());
select public.my_contributor_profile() as p1 \gset
select pg_temp.pcheck((:'p1'::jsonb->'reviews'->>'completed')::int=1 and (:'p1'::jsonb->'reviews'->>'articles')::int=1 and (:'p1'::jsonb->>'research_grade')::int=0,'one saved review counted; one review alone is not Research Grade');
select pg_temp.pcheck(jsonb_array_length(:'p1'::jsonb->'top_processes')=least(:n_process,10) and jsonb_array_length(:'p1'::jsonb->'top_principles')=least(:n_principle,10),'top processes and principles come from the saved labels');
select pg_temp.pcheck(coalesce((:'p1'::jsonb->'label_types'->>'process')::int,0)=:n_process,'label types counted by kind');
select pg_temp.pcheck(:'p1'::jsonb->>'display_name'='Public Reviewer' and :'p1'::jsonb->>'public_id'=:'pub1' and :'p1'::jsonb->>'first_review' ~ '^\d{4}-\d{2}$','own profile carries name, public link and first review month');
select pg_temp.pcheck(not (:'p1'::jsonb::text ~* '(email|cp1@|10000000-0000-0000-0000-0000000000e1)'),'own profile has no email or user id');

-- Reviewer 2 saves a different label set: still not Research Grade.
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e2"}',true);
select public.claim_validation_task()->>'id' as t2 \gset
select public.save_validation_decision(:'t2',:'binding',:version,:'other','save',gen_random_uuid());
select pg_temp.pcheck((public.my_contributor_profile()->>'research_grade')::int=0 and public.my_contributor_profile()->>'public_id' is null,'different labels are not Research Grade; private profile has no public link');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e1"}',true);
select pg_temp.pcheck((public.my_contributor_profile()->>'research_grade')::int=0,'disagreement leaves reviewer 1 at zero');

-- Reviewer 3 matches reviewer 1: both now share a Research Grade article; reviewer 2 does not.
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e3"}',true);
select public.claim_validation_task()->>'id' as t3 \gset
select public.save_validation_decision(:'t3',:'binding',:version,(:'vals'::jsonb||'{"notes":"same labels, with a note"}')::text::jsonb,'save',gen_random_uuid());
select pg_temp.pcheck((public.my_contributor_profile()->>'research_grade')::int=1,'matching reviewer gets Research Grade credit');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e1"}',true);
select pg_temp.pcheck((public.my_contributor_profile()->>'research_grade')::int=1,'first reviewer gets Research Grade credit once two agree');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e2"}',true);
select pg_temp.pcheck((public.my_contributor_profile()->>'research_grade')::int=0,'the disagreeing reviewer gets no Research Grade credit');
select pg_temp.pcheck((public.review_map_research_grade() @> jsonb_build_array(:'article'::text)),'same article appears on the map as Research Grade');

-- Public view.
set local role anon;
select public.contributor_profile(:'pub1') as pp \gset
select pg_temp.pcheck(:'pp'::jsonb->>'display_name'='Public Reviewer' and (:'pp'::jsonb->'reviews'->>'completed')::int=1 and (:'pp'::jsonb->>'research_grade')::int=1,'opted-in contributor has a public profile');
select pg_temp.pcheck(not (:'pp'::jsonb::text ~* '(email|cp1@|10000000-0000-0000-0000-0000000000e1|public_credit)'),'public profile has no email, user id or settings');
select pg_temp.pcheck(public.contributor_profile(:'pub2') is null,'no public profile without opting into public credit');
select pg_temp.pcheck(public.contributor_profile(gen_random_uuid()) is null,'unknown id returns nothing');
select pg_temp.pcheck(public.contributor_profile('10000000-0000-0000-0000-0000000000e1') is null,'a user id is not accepted as a public id');
reset role;
update catalog_private.profiles set display_name='' where user_id='10000000-0000-0000-0000-0000000000e1';
set local role anon;
select pg_temp.pcheck(public.contributor_profile(:'pub1') is null,'no public profile without a display name');
reset role;
update catalog_private.articles set excluded=true where id=:'article';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000e3"}',true);
select pg_temp.pcheck((public.my_contributor_profile()->>'research_grade')::int=0 and (public.my_contributor_profile()->'reviews'->>'completed')::int=1,'excluded articles drop out of Research Grade but the review still counts');
reset role;
rollback;
