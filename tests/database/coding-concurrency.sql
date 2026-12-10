\set ON_ERROR_STOP on
create schema coding_test;
grant usage on schema coding_test to authenticated;
create function coding_test.login(u integer) returns text language sql as $$select set_config('request.jwt.claims',jsonb_build_object('sub','10000000-0000-0000-0000-'||lpad(u::text,12,'0'))::text,true)$$;
create function coding_test.assessment() returns jsonb language sql as $$select '{"labels":[],"candidates":[],"article_kind":"undetermined","disposition":"insufficient_source","empty_reasons":{"processes":"No sufficient evidence","principles":"No sufficient evidence","other_tags":"No sufficient evidence"},"gaps":["Source not accessed"],"inspected_coverage":"Source link recorded; body not accessed","evidence":{"basis":"not_accessed","locator":"","source_url":"https://example.org/paper","rationale":"The primary source was not accessed in this fixture."},"prior_exposure":{"canonical":false,"ai":false},"source_alignment":"not_accessed","ai_feedback":[]}'::jsonb$$;
create function coding_test.save(u integer,request integer,assisted boolean default false) returns jsonb language plpgsql as $$
declare t jsonb; p jsonb:=coding_test.assessment(); begin
 perform coding_test.login(u);t:=public.coding_tasks()->'tasks'->0;
 if assisted then
  p:=jsonb_set(p,'{prior_exposure,ai}','true');
  p:=jsonb_set(p,'{ai_feedback}',(select jsonb_agg(jsonb_build_object('pass',x->>'pass','review_hash',x->>'review_hash','outcome','insufficient','rationale','The source was not accessed in this synthetic fixture.')) from jsonb_array_elements(public.reveal_coding_ai((t->>'id')::uuid,t->>'binding_key',1)->'assessments') x));
  return public.save_coding_assisted((t->>'id')::uuid,t->>'binding_key',1,p,('30000000-0000-0000-0000-'||lpad(request::text,12,'0'))::uuid);
 end if;
 return public.save_coding_baseline((t->>'id')::uuid,t->>'binding_key',1,p,('30000000-0000-0000-0000-'||lpad(request::text,12,'0'))::uuid);
end $$;
create function coding_test.reveal(u integer) returns jsonb language plpgsql as $$declare t jsonb;begin perform coding_test.login(u);t:=public.coding_tasks()->'tasks'->0;return public.reveal_coding_ai((t->>'id')::uuid,t->>'binding_key',1);end$$;
revoke execute on all functions in schema coding_test from public;
grant execute on all functions in schema coding_test to authenticated;
insert into auth.users(id,email) values ('10000000-0000-0000-0000-000000000084','fresh-fixture@example.org');
select catalog_private.import_coding(jsonb_build_object('schema_version',1,'items',(select jsonb_agg(payload||jsonb_build_object('user_ids',jsonb_build_array('10000000-0000-0000-0000-000000000082','10000000-0000-0000-0000-000000000084'))) from catalog_private.coding_items))::text);
