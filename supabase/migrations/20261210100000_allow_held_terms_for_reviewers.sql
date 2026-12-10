-- Human reviewers may choose terms that the codebook holds for scientific decision
-- (unresolved_boundary). Each such use is recorded in held_terms for operator review.
-- Same signature and grants; saves without held terms are stored exactly as before.
begin;
create or replace function public.save_validation_decision(p_task_id uuid,p_binding_key text,p_article_version integer,p_values jsonb,p_decision text,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.validation_tasks:=catalog_private.validation_owned(p_task_id,true);
 i catalog_private.coding_items;prior catalog_private.validation_assessments;h catalog_private.validation_assessments;
 base jsonb;vocab jsonb;book jsonb;labels jsonb;value jsonb;term text;kind text;result text;assessment jsonb;overrides jsonb:=coalesce(p_values->'kind_overrides','{}'::jsonb);held jsonb;
begin
 if p_request_id is null or p_decision is null or p_decision not in ('save','insufficient')
 or jsonb_typeof(p_values) is distinct from 'object' or not(p_values ?& array['labels','article_kind','notes'])
 or (p_values-array['labels','article_kind','notes','kind_overrides'])<>'{}'::jsonb
 or jsonb_typeof(overrides) is distinct from 'object'
 or jsonb_typeof(p_values->'labels') is distinct from 'array' or jsonb_array_length(p_values->'labels')>200
 or jsonb_typeof(p_values->'notes') is distinct from 'string' or length(p_values->>'notes')>4000
 or p_values->>'article_kind' is null or p_values->>'article_kind' not in ('empirical','simulation','mixed','review','biographical','other','undetermined')
 then raise exception 'Invalid article decision values' using errcode='22023';end if;
 if p_binding_key is distinct from t.binding_key then raise exception 'Binding differs' using errcode='40001';end if;
 select * into i from catalog_private.coding_items where binding_key=t.binding_key;
 if p_article_version is distinct from i.article_version then raise exception 'Article version differs' using errcode='40001';end if;
 select review_bytes::jsonb into base from catalog_private.coding_ai where binding_key=i.binding_key and pass='A';
 vocab:=(i.payload->'method_bytes'->>'vocabulary')::jsonb;book:=(i.payload->'method_bytes'->>'codebook')::jsonb;
 if base is null then raise exception 'Pinned proposal missing' using errcode='55000';end if;
 for value in select x from jsonb_array_elements(p_values->'labels') x loop
  if jsonb_typeof(value)<>'string' then raise exception 'Labels must be vocabulary terms' using errcode='22023';end if;
  term:=value#>>'{}';kind:=vocab->>term;
  if kind is null or length(term)>500 or kind not in ('process','principle','measure','phenomenon','model')
  then raise exception 'Labels must be vocabulary terms' using errcode='22023';end if;
 end loop;
 if (select count(*)<>count(distinct x) from jsonb_array_elements(p_values->'labels') x) then raise exception 'Duplicate labels' using errcode='22023';end if;
 -- A reviewer may place a selected term under a different type than the vocabulary assigns.
 -- The vocabulary type is kept on each label; the reviewer's choice is stored separately.
 for term,value in select key,v from jsonb_each(overrides) e(key,v) loop
  if not exists(select 1 from jsonb_array_elements_text(p_values->'labels') x where x=term)
  or jsonb_typeof(value)<>'string' or value#>>'{}' not in ('process','principle','measure','phenomenon','model') or value#>>'{}'=vocab->>term
  then raise exception 'Type changes must name a selected term and a different type' using errcode='22023';end if;
 end loop;
 if jsonb_array_length(p_values->'labels')>0 and (i.payload->'source'->>'tier' in ('stored_abstract','title_only','unavailable') or p_values->>'article_kind' not in ('empirical','simulation','mixed')) then raise exception 'The available source/kind cannot support these labels' using errcode='22023';end if;
 if p_decision='insufficient' and (p_values->'labels'<>'[]'::jsonb or p_values->>'article_kind'<>'undetermined') then raise exception 'Insufficient-source decision must have no affirmative labels' using errcode='22023';end if;
 select coalesce(jsonb_agg(jsonb_build_object('term',x,'kind',vocab->>x) order by x),'[]'::jsonb) into labels from jsonb_array_elements_text(p_values->'labels') x;
 assessment:=jsonb_build_object('workflow','quick_validation_v1','decision',p_decision,'labels',labels,
 'article_kind',p_values->>'article_kind','notes',p_values->>'notes','ai_exposure',true,
 'source_access',case when p_decision='insufficient' then 'not_accessed' else 'not_reported' end,
 'comparison_basis','label_terms_and_article_kind')
 || case when overrides<>'{}'::jsonb then jsonb_build_object('kind_overrides',overrides) else '{}'::jsonb end;
 -- Terms the codebook holds for scientific decision may be chosen by people; each use is marked.
 select coalesce(jsonb_agg(x order by x),'[]'::jsonb) into held from jsonb_array_elements_text(p_values->'labels') x where book->'labels'->x->>'unresolved_boundary'='true';
 if held<>'[]'::jsonb then assessment:=assessment||jsonb_build_object('held_terms',held);end if;
 select * into prior from catalog_private.validation_assessments where user_id=u and request_id=p_request_id;
 if found then
  if prior.task_id<>t.id or prior.assessment is distinct from assessment then raise exception 'Conflicting retry' using errcode='22023';end if;
  return catalog_private.validation_receipt(prior);
 end if;
 i:=catalog_private.validation_current(t);
 result:=case when p_decision='insufficient' or (base->>'disposition'='insufficient_source' and labels='[]'::jsonb and p_values->>'article_kind'='undetermined') then 'insufficient'
 when p_values->>'article_kind'=base->>'article_kind' and
 (select coalesce(jsonb_agg(x order by x),'[]'::jsonb) from jsonb_array_elements_text(p_values->'labels') x)=
 (select coalesce(jsonb_agg(l->>'term' order by l->>'term'),'[]'::jsonb) from jsonb_array_elements(base->'labels') l)
 and overrides='{}'::jsonb
 then 'confirmed' else 'changed' end;
 insert into catalog_private.validation_assessments(task_id,user_id,request_id,base_pass,outcome,assessment)
 values(t.id,u,p_request_id,'A',result,assessment) returning * into h;
 return catalog_private.validation_receipt(h);
end $$;
revoke all on function public.save_validation_decision(uuid,text,integer,jsonb,text,uuid) from public,anon,authenticated;
grant execute on function public.save_validation_decision(uuid,text,integer,jsonb,text,uuid) to authenticated;
commit;
