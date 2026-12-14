\set ON_ERROR_STOP on
begin;
create function pg_temp.mcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.merror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000a7','mod-term@example.test'),('10000000-0000-0000-0000-0000000000a8','contrib-term@example.test'),('10000000-0000-0000-0000-0000000000a9','plain-term@example.test');
insert into catalog_private.moderators(user_id) values('10000000-0000-0000-0000-0000000000a7');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000a8"}',true);
select public.propose_term('Moderated Term','process','A process term proposed to test moderator review.','It differs from every existing process term in the list.',array[]::text[],null,gen_random_uuid()) as other \gset
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000a7"}',true);
select public.propose_term('Moderator Own Term','process','A process term proposed by the moderator themselves.','It differs from every existing process term in the list.',array[]::text[],null,gen_random_uuid()) as own \gset
select pg_temp.mcheck((public.term_proposals()->>'pending_count')::int>=2,'moderator sees the term proposal queue');
select pg_temp.mcheck(public.decide_term_proposal((:'other'::jsonb->>'id')::uuid,'accepted','Clear and distinct.')->>'status'='accepted','moderator decides another person''s proposal');
select pg_temp.merror(format('select public.decide_term_proposal(%L,''accepted'',null)',:'own'::jsonb->>'id'),'42501','moderator cannot decide their own proposal');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-0000000000a9"}',true);
select pg_temp.merror('select public.term_proposals()','42501','ordinary accounts still cannot open the queue');
reset role;
rollback;
