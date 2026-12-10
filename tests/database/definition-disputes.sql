\set ON_ERROR_STOP on
begin;
create function pg_temp.dcheck(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.derror(q text,state text,label text) returns void language plpgsql as $$declare got text;begin begin execute q;exception when others then get stacked diagnostics got=returned_sqlstate;if got<>state then raise exception 'FAIL % expected % got %',label,state,got;end if;raise notice 'PASS: %',label;return;end;raise exception 'FAIL % succeeded',label;end $$;
insert into auth.users(id,email) values('10000000-0000-0000-0000-000000000096','dispute-operator@example.test'),('10000000-0000-0000-0000-000000000097','dispute-reviewer@example.test'),('10000000-0000-0000-0000-000000000098','dispute-other@example.test');
insert into catalog_private.operators(user_id) values('10000000-0000-0000-0000-000000000096');
select binding_key as binding from catalog_private.coding_items where current limit 1 \gset
select (select k from jsonb_object_keys((payload->'method_bytes'->>'vocabulary')::jsonb) k order by k limit 1) as term from catalog_private.coding_items where binding_key=:'binding' \gset
insert into catalog_private.validation_pool(binding_key,enabled) values(:'binding',true) on conflict(binding_key) do update set enabled=true;
select pg_temp.dcheck(not has_function_privilege('anon','public.propose_definition_change(text,text,text,uuid,uuid)','EXECUTE'),'anonymous cannot dispute definitions');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000097"}',true);
select public.claim_validation_task()->>'id' as task \gset
select public.propose_definition_change(:'term','The exclusion rule would reject standard uses of this term.','',:'task','40000000-0000-0000-0000-000000000097') as dispute \gset
select pg_temp.dcheck(:'dispute'::jsonb->>'proposal_type'='definition_change' and :'dispute'::jsonb->>'status'='pending' and :'dispute'::jsonb->>'term'=:'term','definition dispute saved for an existing term');
select pg_temp.dcheck(public.propose_definition_change(:'term','The exclusion rule would reject standard uses of this term.','',:'task','40000000-0000-0000-0000-000000000097')->>'id'=:'dispute'::jsonb->>'id','retry returns the same dispute');
select pg_temp.dcheck(public.propose_definition_change('measure','Stimulus types do not belong with measures.','A measure is a recorded output variable.',:'task',gen_random_uuid())->>'kind'='measure','label types can be disputed');
select pg_temp.derror(format('select public.propose_definition_change(%L,''Another long enough problem description.'','''',%L,gen_random_uuid())',:'term',:'task'),'23505','one pending dispute per term per reviewer');
select pg_temp.derror(format('select public.propose_definition_change(''Not A Vocabulary Term'',''A long enough problem description here.'','''',%L,gen_random_uuid())',:'task'),'22023','only existing terms or types can be disputed');
select pg_temp.derror(format('select public.propose_definition_change(%L,''short'','''',%L,gen_random_uuid())',:'term',:'task'),'23514','problem description required');
select pg_temp.dcheck(public.propose_term('Brand New Term Name','process','A definition comfortably over twenty characters.','A rationale that is comfortably over thirty characters long.',null,null,gen_random_uuid())->>'proposal_type'='new_term','new-term proposals still work unchanged');
select pg_temp.derror('select public.propose_term(''Another New Term'',''process'',''short'',''A rationale that is comfortably over thirty characters long.'',null,null,gen_random_uuid())','23514','new-term definitions still required');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000098"}',true);
select pg_temp.derror(format('select public.propose_definition_change(%L,''A long enough problem description here.'','''',%L,gen_random_uuid())',:'term',:'task'),'22023','cannot dispute through another user''s task');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000096"}',true);
select pg_temp.dcheck((select count(*)=2 from jsonb_array_elements(public.term_proposals()->'proposals') p where p->>'proposal_type'='definition_change'),'operator sees disputes in the queue');
select pg_temp.dcheck(public.decide_term_proposal((:'dispute'::jsonb->>'id')::uuid,'accepted','Will revise the exclusion wording.')->>'status'='accepted','operator decides a dispute');
reset role;
select pg_temp.dcheck((select (payload->'method_bytes'->>'codebook') is not null from catalog_private.coding_items where binding_key=:'binding'),'codebook untouched by decisions');
rollback;
