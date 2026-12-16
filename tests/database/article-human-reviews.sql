\set ON_ERROR_STOP on
begin;
create function pg_temp.hcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.herror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select ci.binding_key as binding,ci.article_id as article,ci.article_version as version from catalog_private.coding_items ci join catalog_private.coding_ai a on a.binding_key=ci.binding_key and a.pass='A'
 where ci.current and coalesce(ci.payload->'source'->>'tier','') not in ('stored_abstract','title_only','unavailable') and jsonb_array_length(a.review_bytes::jsonb->'labels')>=1 order by ci.binding_key limit 1 \gset
select jsonb_build_object('labels',(select coalesce(jsonb_agg(l->>'term'),'[]'::jsonb) from jsonb_array_elements(a.review_bytes::jsonb->'labels') l),'article_kind',a.review_bytes::jsonb->>'article_kind','notes','') as vals,
 (select l->>'term' from jsonb_array_elements(a.review_bytes::jsonb->'labels') l order by l->>'term' limit 1) as first_term
 from catalog_private.coding_ai a where binding_key=:'binding' and pass='A' \gset
select (select k from jsonb_object_keys((payload->'method_bytes'->>'vocabulary')::jsonb) k where not (:'vals'::jsonb->'labels') ? k order by k limit 1) as extra
 from catalog_private.coding_items where binding_key=:'binding' \gset
select (:'vals'::jsonb || jsonb_build_object('labels',(:'vals'::jsonb->'labels') || to_jsonb(:'extra'::text),'notes','PRIVATE NOTE TEXT'))::text as other \gset
-- Public AI summaries for the article (as imported in production), from the same AI passes.
insert into catalog_private.ai_label_summaries(article_id,pass,labels,article_kind,review_hash)
 select :'article',a.pass,a.review_bytes::jsonb->'labels',a.review_bytes::jsonb->>'article_kind',encode(sha256(convert_to(a.review_bytes,'UTF8')),'hex')
 from catalog_private.coding_ai a where a.binding_key=:'binding' on conflict(article_id,pass) do nothing;
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000f1','hr1@example.test'),('10000000-0000-0000-0000-0000000000f2','hr2@example.test'),('10000000-0000-0000-0000-0000000000f3','hr3@example.test'),('10000000-0000-0000-0000-0000000000f4','hr4@example.test');
insert into catalog_private.profiles(user_id,display_name,public_credit) values('10000000-0000-0000-0000-0000000000f1','Named Reviewer',true),('10000000-0000-0000-0000-0000000000f2','Hidden Name',false)
 on conflict(user_id) do update set display_name=excluded.display_name,public_credit=excluded.public_credit;
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;

select pg_temp.hcheck(not has_function_privilege('anon','public.article_reviews_for_me(uuid)','EXECUTE') and has_function_privilege('anon','public.article_reviews(uuid)','EXECUTE')
 and not has_function_privilege('anon','catalog_private.article_review_record(uuid)','EXECUTE') and not has_function_privilege('authenticated','catalog_private.article_review_record(uuid)','EXECUTE'),'public list for visitors; signed-in view needs sign-in; record builder private');
set local role anon;
select pg_temp.hcheck((public.article_reviews(:'article')->>'count')::int=0 and jsonb_array_length(public.article_reviews(:'article')->'reviews')=0 and public.article_reviews(:'article')->'ai' ? 'A','no reviews yet; AI labels present');
select pg_temp.hcheck(public.article_reviews(gen_random_uuid()) is null,'unknown article returns nothing');

-- Reviewer 1 (public name) saves the AI labels; reviewer 2 (no public credit) adds a label with a private note.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000f1"}',true);
select public.claim_validation_task()->>'id' as t1 \gset
select public.save_validation_decision(:'t1',:'binding',:version,:'vals','save',gen_random_uuid());
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000f2"}',true);
select public.claim_validation_task()->>'id' as t2 \gset
select public.save_validation_decision(:'t2',:'binding',:version,:'other','save',gen_random_uuid());
set local role anon;
select public.article_reviews(:'article') as rec \gset
select pg_temp.hcheck((:'rec'::jsonb->>'count')::int=2 and jsonb_array_length(:'rec'::jsonb->'reviews')=2,'visitors see both reviews');
select pg_temp.hcheck(:'rec'::jsonb->'reviews'->0->>'reviewer'='Named Reviewer' and :'rec'::jsonb->'reviews'->0->>'public_id' is not null,'opted-in reviewer shown by name with profile link');
select pg_temp.hcheck(:'rec'::jsonb->'reviews'->1->>'reviewer' is null and :'rec'::jsonb->'reviews'->1->>'public_id' is null,'reviewer without public credit is not named');
select pg_temp.hcheck(not (:'rec'::jsonb::text ~* '(Hidden Name|PRIVATE NOTE|hr[0-9]@|10000000-0000-0000-0000-0000000000f)'),'no private names, notes, emails or user ids');
select pg_temp.hcheck(:'rec'::jsonb->'reviews'->1->'added'=jsonb_build_array(:'extra'::text) and jsonb_array_length(:'rec'::jsonb->'reviews'->0->'added')=0 and jsonb_array_length(:'rec'::jsonb->'reviews'->0->'removed')=0,'labels added to the AI pass are listed');
select pg_temp.hcheck(not (:'rec'::jsonb->>'research_grade')::boolean and :'rec'::jsonb->'agreed_labels'='null'::jsonb and not (:'rec'::jsonb->'reviews'->0->>'agrees')::boolean,'different label sets: not Research Grade');
select pg_temp.hcheck(:'rec'::jsonb->'reviews'->0->>'month' ~ '^\d{4}-\d{2}$' and :'rec'::jsonb->'reviews'->0->>'outcome'='confirmed','month and outcome shown');

-- Signed-in visibility (option B).
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000f3"}',true);
select public.article_reviews_for_me(:'article') as hid \gset
select pg_temp.hcheck((:'hid'::jsonb->>'hidden')::boolean and jsonb_array_length(:'hid'::jsonb->'reviews')=0 and (:'hid'::jsonb->>'count')::int=2 and :'hid'::jsonb->'agreed_labels'='null'::jsonb,'signed-in person who has not reviewed sees counts only');
select pg_temp.hcheck(:'hid'::jsonb->'ai' ? 'A','AI labels still shown to them');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000f1"}',true);
select pg_temp.hcheck(not (public.article_reviews_for_me(:'article')->>'hidden')::boolean and jsonb_array_length(public.article_reviews_for_me(:'article')->'reviews')=2 and (public.article_reviews_for_me(:'article')->>'reviewed_by_me')::boolean,'a reviewer sees everyone''s reviews after reviewing');

-- Reviewer 3 matches reviewer 1: Research Grade with agreed labels.
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000f3"}',true);
select public.claim_validation_task()->>'id' as t3 \gset
select public.save_validation_decision(:'t3',:'binding',:version,:'vals','save',gen_random_uuid());
set local role anon;
select public.article_reviews(:'article') as rg \gset
select pg_temp.hcheck((:'rg'::jsonb->>'research_grade')::boolean and jsonb_array_length(:'rg'::jsonb->'agreed_labels')=jsonb_array_length(:'vals'::jsonb->'labels'),'matching reviews make Research Grade with the agreed labels');
select pg_temp.hcheck((:'rg'::jsonb->'reviews'->0->>'agrees')::boolean and not (:'rg'::jsonb->'reviews'->1->>'agrees')::boolean and (:'rg'::jsonb->'reviews'->2->>'agrees')::boolean,'agreeing reviews marked; the different one is not');
select pg_temp.hcheck((public.review_map_research_grade() @> jsonb_build_array(:'article'::text)),'map agrees it is Research Grade');

-- Current label types: moving a term changes how both AI and human labels display.
reset role;
insert into catalog_private.vocabulary_updates(term,kind,entry,reason) values(:'first_term','apparatus',null,'test move') on conflict(term) do update set kind='apparatus';
set local role anon;
select pg_temp.hcheck((select bool_and(l->>'kind'='apparatus') from jsonb_array_elements(public.article_reviews(:'article')->'ai'->'A'->'labels') l where l->>'term'=:'first_term')
 and (select bool_and(l->>'kind'='apparatus') from jsonb_array_elements(public.article_reviews(:'article')->'reviews'->0->'labels') l where l->>'term'=:'first_term'),'label types shown as currently defined');
reset role;
select pg_temp.hcheck(not exists(select 1 from jsonb_array_elements(catalog_private.contributor_profile_data('10000000-0000-0000-0000-0000000000f1')->'top_processes') t where t->>'term'=:'first_term')
 and coalesce((catalog_private.contributor_profile_data('10000000-0000-0000-0000-0000000000f1')->'label_types'->>'apparatus')::int,0)>=1,'profile counts the moved term under its current type');
set local role anon;

-- Excluded articles disappear.
reset role;
update catalog_private.articles set excluded=true where id=:'article';
set local role anon;
select pg_temp.hcheck(public.article_reviews(:'article') is null,'excluded articles return nothing');
reset role;
rollback;
