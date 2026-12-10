\set ON_ERROR_STOP on
begin;
create function pg_temp.tcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.terror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
insert into auth.users(id,email) values('10000000-0000-0000-0000-000000000091','term-operator@example.test'),('10000000-0000-0000-0000-000000000092','term-reviewer@example.test'),('10000000-0000-0000-0000-000000000093','term-other@example.test');
insert into catalog_private.operators(user_id) values('10000000-0000-0000-0000-000000000091');
select binding_key as binding from catalog_private.coding_items where current limit 1 \gset
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
select pg_temp.tcheck((select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog_private' and c.relname='term_proposals'),'proposal table has row security');
select pg_temp.tcheck(not has_table_privilege('authenticated','catalog_private.term_proposals','SELECT,INSERT,UPDATE,DELETE') and not has_table_privilege('anon','catalog_private.term_proposals','SELECT'),'no direct table access');
select pg_temp.tcheck(not has_function_privilege('anon','public.propose_term(text,text,text,text,text[],uuid,uuid)','EXECUTE'),'anonymous cannot propose');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000092"}',true);
select public.claim_validation_task()->>'id' as task \gset
select public.propose_term(' Response Latency Drift ','measure','Change in response latency across successive trials within a session.','Existing latency terms describe a single measurement; this names a within-session trend that several articles analyze directly.',array['Latency',' Latency ',''],:'task','40000000-0000-0000-0000-000000000091') as proposal \gset
select pg_temp.tcheck(:'proposal'::jsonb->>'status'='pending' and :'proposal'::jsonb->>'term'='Response Latency Drift','proposal saved as pending with trimmed term');
select pg_temp.tcheck(:'proposal'::jsonb->'similar_terms'='["Latency"]'::jsonb,'similar terms trimmed and deduplicated');
select pg_temp.tcheck(:'proposal'::jsonb->>'article_title' is not null,'article context recorded from the reviewer''s own task');
select pg_temp.tcheck(not (:'proposal'::jsonb ?| array['user_id','proposer','request_id','decided_by','task_id']),'reviewer view omits identities');
select pg_temp.tcheck(public.propose_term(' Response Latency Drift ','measure','Change in response latency across successive trials within a session.','Existing latency terms describe a single measurement; this names a within-session trend that several articles analyze directly.',array['Latency'],:'task','40000000-0000-0000-0000-000000000091')->>'id'=:'proposal'::jsonb->>'id','retry with same request returns original');
select pg_temp.terror('select public.propose_term(''response latency drift'',''measure'',''A second copy of the same proposal text here.'',''Same term proposed again with a new request id by the same user.'',null,null,gen_random_uuid())','23505','duplicate pending term rejected');
select pg_temp.terror('select public.propose_term(''X'',''measure'',''Too short a term name for the vocabulary.'',''The term name is a single character, which should be rejected.'',null,null,gen_random_uuid())','23514','term length enforced');
select pg_temp.terror('select public.propose_term(''Valid Term Name'',''measure'',''Definition long enough to pass checks.'',''too short'',null,null,gen_random_uuid())','23514','rationale required');
select pg_temp.terror('select public.propose_term(''Valid Term Name'',''widget'',''Definition long enough to pass checks.'',''A rationale that is comfortably over thirty characters long.'',null,null,gen_random_uuid())','23514','kind restricted to label kinds');
select pg_temp.terror('select public.term_proposals()','42501','reviewer cannot list all proposals');
select pg_temp.terror(format('select public.decide_term_proposal(%L,''accepted'',null)',:'proposal'::jsonb->>'id'),'42501','reviewer cannot accept own proposal');
select pg_temp.tcheck(jsonb_array_length(public.my_term_proposals())=1,'reviewer sees own proposal');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000093"}',true);
select pg_temp.tcheck(jsonb_array_length(public.my_term_proposals())=0,'other users cannot see the proposal');
select pg_temp.terror(format('select public.propose_term(''Another Valid Term'',''process'',''Definition long enough to pass checks.'',''A rationale that is comfortably over thirty characters long.'',null,%L,gen_random_uuid())',:'task'),'22023','cannot attach a proposal to another user''s task');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000091"}',true);
select public.term_proposals() as queue \gset
select pg_temp.tcheck((:'queue'::jsonb->>'pending_count')::int=1 and :'queue'::jsonb->'proposals'->0->>'proposer'='Unnamed contributor','operator sees pending count and proposer label');
select public.decide_term_proposal((:'proposal'::jsonb->>'id')::uuid,'accepted','Distinct from Latency; add to the next vocabulary revision.') as decided \gset
select pg_temp.tcheck(:'decided'::jsonb->>'status'='accepted' and :'decided'::jsonb->>'decided_at' is not null,'operator accepts proposal');
select pg_temp.tcheck(public.decide_term_proposal((:'proposal'::jsonb->>'id')::uuid,'accepted','Distinct from Latency; add to the next vocabulary revision.')->>'status'='accepted','decision replay is idempotent');
select pg_temp.terror(format('select public.decide_term_proposal(%L,''declined'',null)',:'proposal'::jsonb->>'id'),'23505','decided proposal cannot be reversed silently');
select pg_temp.tcheck((public.term_proposals()->>'pending_count')::int=0,'pending count drops after decision');
reset role;
select pg_temp.tcheck(not exists(select 1 from catalog_private.coding_items ci, jsonb_each_text(coalesce(ci.payload->'method'->'vocabulary','{}'::jsonb)) v where v.key='Response Latency Drift'),'acceptance does not change the vocabulary');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000092"}',true);
select pg_temp.tcheck(public.my_term_proposals()->0->>'status'='accepted' and public.my_term_proposals()->0->>'decision_note' like 'Distinct%','reviewer sees decision and note');
rollback;
