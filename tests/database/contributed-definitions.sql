\set ON_ERROR_STOP on
begin;
create function pg_temp.ccheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.cerror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
select (select k from jsonb_object_keys((payload->'method_bytes'->>'vocabulary')::jsonb) k order by k limit 1) as term from catalog_private.coding_items where current order by binding_key limit 1 \gset
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000d1','contributor@example.test'),('10000000-0000-0000-0000-0000000000d2','moderator@example.test'),('10000000-0000-0000-0000-0000000000d3','operator@example.test');
insert into catalog_private.moderators(user_id) values('10000000-0000-0000-0000-0000000000d2');
insert into catalog_private.operators(user_id) values('10000000-0000-0000-0000-0000000000d3');
insert into catalog_private.profiles(user_id,display_name,public_credit) values('10000000-0000-0000-0000-0000000000d1','Pat Contributor',true) on conflict(user_id) do update set display_name=excluded.display_name,public_credit=true;
select pg_temp.ccheck((select relrowsecurity from pg_class where oid='catalog_private.contributed_definitions'::regclass) and not has_table_privilege('authenticated','catalog_private.contributed_definitions','SELECT'),'table is private');
select '{"type":"article","authors":"Skinner, B. F.","year":"1950","title":"Are theories of learning necessary?","container":"Psychological Review","volume":"57","pages":"193-216","doi":"10.1037/h0054367","junk":"dropped"}' as cite \gset
set local role anon;
select pg_temp.ccheck(public.accepted_definitions()='[]'::jsonb,'nothing public before review');
select pg_temp.cerror(format('select public.contribute_definition(%L,''paraphrase'',''A paraphrase written by an anonymous visitor.'',null,%L,gen_random_uuid())',:'term',:'cite'),'42501','signed-out visitors cannot contribute');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000d1"}',true);
select public.contribute_definition(:'term','quote','A short quoted definition taken from the cited article.','194',:'cite','40000000-0000-0000-0000-0000000000d1') as q \gset
select pg_temp.ccheck(:'q'::jsonb->>'status'='pending' and not (:'q'::jsonb->'citation' ? 'junk') and :'q'::jsonb->'citation'->>'doi'='10.1037/h0054367','quotation saved pending; unknown citation fields dropped');
select pg_temp.ccheck(public.contribute_definition(:'term','quote','A short quoted definition taken from the cited article.','194',:'cite','40000000-0000-0000-0000-0000000000d1')=:'q'::jsonb,'exact retry returns the same record');
select pg_temp.cerror(format('select public.contribute_definition(%L,''quote'',%L,''5'',%L,gen_random_uuid())',:'term',repeat('word ',51),:'cite'),'22023','quotations over 50 words rejected');
select pg_temp.cerror(format('select public.contribute_definition(%L,''quote'',''A quotation without any page number given.'',null,%L,gen_random_uuid())',:'term',:'cite'),'22023','quotation needs a page');
select pg_temp.cerror(format('select public.contribute_definition(''Not A Real Term'',''paraphrase'',''A paraphrase for a term that does not exist.'',null,%L,gen_random_uuid())',:'cite'),'22023','unknown terms rejected');
select pg_temp.cerror(format('select public.contribute_definition(%L,''paraphrase'',''A paraphrase with a citation missing its year.'',null,%L,gen_random_uuid())',:'term','{"type":"article","authors":"Someone","title":"Untitled"}'),'22023','citation needs a year');
select pg_temp.cerror(format('select public.contribute_definition(%L,''paraphrase'',''A paraphrase with a malformed digital object identifier.'',null,%L,gen_random_uuid())',:'term',(:'cite'::jsonb||'{"doi":"not-a-doi"}')::text),'22023','malformed DOI rejected');
select public.contribute_definition(:'term','paraphrase','My own summary of how the cited author defines this term.',null,:'cite','40000000-0000-0000-0000-0000000000d4') as para \gset
select pg_temp.ccheck(jsonb_array_length(public.my_contributed_definitions())=2,'contributor sees their own submissions');
select pg_temp.cerror('select public.contributed_definitions_review()','42501','contributors cannot open the review queue');
select pg_temp.cerror(format('select public.decide_contributed_definition(%L,''accepted'',null)',:'q'::jsonb->>'id'),'42501','contributors cannot accept their own');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000d2"}',true);
select pg_temp.ccheck((public.contributed_definitions_review()->>'pending_count')::int=2,'moderator sees the queue');
select public.decide_contributed_definition((:'q'::jsonb->>'id')::uuid,'accepted','Checked against the article.') as acc \gset
select pg_temp.ccheck(:'acc'::jsonb->>'status'='accepted','moderator accepts');
select pg_temp.ccheck(public.decide_contributed_definition((:'q'::jsonb->>'id')::uuid,'accepted',null)->>'status'='accepted','repeat decision is a no-op');
select pg_temp.cerror(format('select public.decide_contributed_definition(%L,''declined'',null)',:'q'::jsonb->>'id'),'40001','decided items cannot flip');
select public.decide_contributed_definition((:'para'::jsonb->>'id')::uuid,'declined','Please add the page.');
reset role;
set local role anon;
select pg_temp.ccheck(jsonb_array_length(public.accepted_definitions())=1 and public.accepted_definitions()->0->>'contributor'='Pat Contributor','only accepted definitions are public, with opted-in credit');
select pg_temp.ccheck(not (public.accepted_definitions()->0 ? 'decision_note') and public.accepted_definitions()::text !~* '@|10000000-0000-0000-0000-0000000000d1','public list has no notes, emails or account ids');
reset role;
update catalog_private.profiles set public_credit=false where user_id='10000000-0000-0000-0000-0000000000d1';
set local role anon;
select pg_temp.ccheck(public.accepted_definitions()->0->>'contributor' is null,'no name without public credit');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000d2"}',true);
select public.contribute_definition(:'term','paraphrase','A moderator paraphrase of the same cited definition here.',null,:'cite',gen_random_uuid()) as own \gset
select pg_temp.cerror(format('select public.decide_contributed_definition(%L,''accepted'',null)',:'own'::jsonb->>'id'),'42501','moderators cannot accept their own');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000d3"}',true);
select pg_temp.ccheck(public.decide_contributed_definition((:'own'::jsonb->>'id')::uuid,'accepted',null)->>'status'='accepted','operator may decide others and own');
reset role;
rollback;
