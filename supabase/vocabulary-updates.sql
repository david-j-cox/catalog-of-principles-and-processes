-- Vocabulary updates (David, 2026-12-12). Adds the label type "Equipment or Apparatus"
-- (key: apparatus), moves the four maze terms into it, and adds random-ratio,
-- random-interval and random-time schedules, which are distinct from VR/VI/VT.
-- Each article's pinned method copy (codebook and vocabulary) is never edited: the
-- updates live in their own table and are layered over the pinned copy when a task
-- is shown or saved. Saved labels record the type in effect at the time of review.
begin;
create table catalog_private.vocabulary_updates(
 term text primary key check(length(term) between 1 and 500),
 kind text not null check(kind in ('process','principle','measure','phenomenon','model','apparatus')),
 entry jsonb check(entry is null or jsonb_typeof(entry)='object'),
 reason text not null,
 created_at timestamptz not null default now());
alter table catalog_private.vocabulary_updates enable row level security;
revoke all on catalog_private.vocabulary_updates from public,anon,authenticated;
create table catalog_private.kind_rule_updates(
 kind text primary key check(kind in ('process','principle','measure','phenomenon','model','apparatus')),
 rule text not null,
 created_at timestamptz not null default now());
alter table catalog_private.kind_rule_updates enable row level security;
revoke all on catalog_private.kind_rule_updates from public,anon,authenticated;

create function catalog_private.effective_vocabulary(vocab jsonb) returns jsonb language sql stable set search_path='' as $$
 select coalesce(vocab,'{}'::jsonb)||coalesce((select jsonb_object_agg(term,kind) from catalog_private.vocabulary_updates),'{}'::jsonb)
$$;
create function catalog_private.effective_codebook(book jsonb) returns jsonb language sql stable set search_path='' as $$
 select coalesce(book,'{}'::jsonb)
  ||jsonb_build_object('kind_rules',coalesce(book->'kind_rules','{}'::jsonb)||coalesce((select jsonb_object_agg(kind,rule) from catalog_private.kind_rule_updates),'{}'::jsonb))
  ||jsonb_build_object('labels',coalesce(book->'labels','{}'::jsonb)||coalesce((select jsonb_object_agg(u.term,coalesce(u.entry,book->'labels'->u.term,'{}'::jsonb)||jsonb_build_object('kind',u.kind)) from catalog_private.vocabulary_updates u),'{}'::jsonb))
$$;
revoke all on function catalog_private.effective_vocabulary(jsonb),catalog_private.effective_codebook(jsonb) from public,anon,authenticated;

insert into catalog_private.kind_rule_updates(kind,rule) values('apparatus','A named piece of equipment or testing arrangement used in the study, such as a maze or test arena. Record the apparatus as the article describes it; label the procedure run in it and the behavior measured separately.');
insert into catalog_private.vocabulary_updates(term,kind,entry,reason) values
 ('Elevated Plus Maze','apparatus',null,'Moved to Equipment or Apparatus (David, 2026-12-12).'),
 ('Radial-Arm Maze','apparatus',null,'Moved to Equipment or Apparatus (David, 2026-12-12).'),
 ('T-Maze','apparatus',null,'Moved to Equipment or Apparatus (David, 2026-12-12).'),
 ('Water Maze','apparatus',null,'Moved to Equipment or Apparatus (David, 2026-12-12).'),
 ('Schedule: Random Ratio','process','{"working_definition": "Reinforcing each response with the same fixed probability, so the number of responses per reinforcer varies with no preset list of ratios.", "inclusion_criteria": ["Identify the per-response probability or the RR value (mean ratio, 1/p).", "Locate the rule that applies the same probability to every response."], "exclusions": ["Ratios drawn from a fixed list or progression (VR)."], "nearest_confusions": [{"label": "Schedule: Variable Ratio", "distinction": "VR samples from a preset list of ratios; RR applies a constant probability to each response."}], "unresolved_boundary": false, "notes": ""}','Added: random schedules are distinct from VR (David, 2026-12-12).'),
 ('Schedule: Random Interval','process','{"working_definition": "A reinforcer becomes available with the same fixed probability in each short time unit; the first response after it becomes available is reinforced.", "inclusion_criteria": ["Identify the cycle length and the per-cycle probability, or the stated mean interval.", "Locate the response requirement once the reinforcer is available."], "exclusions": ["Intervals drawn from a fixed list or progression (VI).", "Delivery with no response requirement (RT)."], "nearest_confusions": [{"label": "Schedule: Variable Interval", "distinction": "VI samples from a preset list of intervals; RI sets up reinforcement with a constant probability per time unit."}, {"label": "Schedule: Random Time", "distinction": "RT delivers without a response."}], "unresolved_boundary": false, "notes": ""}','Added: random schedules are distinct from VI (David, 2026-12-12).'),
 ('Schedule: Random Time','process','{"working_definition": "Delivering a reinforcer with the same fixed probability in each short time unit, regardless of responding.", "inclusion_criteria": ["Identify the cycle length and the per-cycle probability, or the stated mean time.", "Locate response-independent delivery."], "exclusions": ["Times drawn from a fixed list or progression (VT).", "Delivery that requires a response (RI)."], "nearest_confusions": [{"label": "Schedule: Variable Time", "distinction": "VT samples from a preset list of times; RT uses a constant probability per time unit."}, {"label": "Schedule: Random Interval", "distinction": "RI requires a response once the reinforcer is available."}], "unresolved_boundary": false, "notes": ""}','Added: random schedules are distinct from VT (David, 2026-12-12).');

-- The task view layers the updates over the pinned method copy. The original view is
-- kept unchanged as a private function; claim_validation_task calls public.validation_task.
alter function public.validation_task(uuid) set schema catalog_private;
alter function catalog_private.validation_task(uuid) rename to validation_task_pinned;
revoke all on function catalog_private.validation_task_pinned(uuid) from public,anon,authenticated;
create function public.validation_task(p_task_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare v jsonb:=catalog_private.validation_task_pinned(p_task_id);
begin
 if v ? 'method' then
  v:=jsonb_set(v,'{method}',v->'method'||jsonb_build_object('vocabulary',catalog_private.effective_vocabulary(v->'method'->'vocabulary'),'codebook',catalog_private.effective_codebook(v->'method'->'codebook')));
 end if;
 return v;
end $$;
revoke all on function public.validation_task(uuid) from public,anon,authenticated;
grant execute on function public.validation_task(uuid) to authenticated;

create or replace function public.save_validation_decision(p_task_id uuid,p_binding_key text,p_article_version integer,p_values jsonb,p_decision text,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.validation_tasks:=catalog_private.validation_owned(p_task_id,true);
 i catalog_private.coding_items;prior catalog_private.validation_assessments;h catalog_private.validation_assessments;
 base jsonb;vocab jsonb;book jsonb;labels jsonb;value jsonb;term text;kind text;result text;assessment jsonb;overrides jsonb:=coalesce(p_values->'kind_overrides','{}'::jsonb);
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
 vocab:=catalog_private.effective_vocabulary((i.payload->'method_bytes'->>'vocabulary')::jsonb);book:=(i.payload->'method_bytes'->>'codebook')::jsonb;
 if base is null then raise exception 'Pinned proposal missing' using errcode='55000';end if;
 for value in select x from jsonb_array_elements(p_values->'labels') x loop
  if jsonb_typeof(value)<>'string' then raise exception 'Labels must be vocabulary terms' using errcode='22023';end if;
  term:=value#>>'{}';kind:=vocab->>term;
  if kind is null or length(term)>500 or kind not in ('process','principle','measure','phenomenon','model','apparatus')
  then raise exception 'Labels must be vocabulary terms' using errcode='22023';end if;
 end loop;
 if (select count(*)<>count(distinct x) from jsonb_array_elements(p_values->'labels') x) then raise exception 'Duplicate labels' using errcode='22023';end if;
 -- A reviewer may place a selected term under a different type than the vocabulary assigns.
 -- The vocabulary type is kept on each label; the reviewer's choice is stored separately.
 for term,value in select key,v from jsonb_each(overrides) e(key,v) loop
  if not exists(select 1 from jsonb_array_elements_text(p_values->'labels') x where x=term)
  or jsonb_typeof(value)<>'string' or value#>>'{}' not in ('process','principle','measure','phenomenon','model','apparatus') or value#>>'{}'=vocab->>term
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

alter table catalog_private.term_proposals drop constraint term_proposals_kind_check;
alter table catalog_private.term_proposals add constraint term_proposals_kind_check check(kind in ('process','principle','measure','phenomenon','model','apparatus'));
create or replace function public.propose_definition_change(p_subject text,p_problem text,p_suggested text,p_task_id uuid,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.term_proposals;article uuid;vocab jsonb;subject_kind text;
begin
 if p_request_id is null or p_task_id is null or p_subject is null then raise exception 'Request, task and subject required' using errcode='22023';end if;
 select ci.article_id,catalog_private.effective_vocabulary((ci.payload->'method_bytes'->>'vocabulary')::jsonb) into article,vocab from catalog_private.validation_tasks vt join catalog_private.coding_items ci on ci.binding_key=vt.binding_key where vt.id=p_task_id and vt.user_id=u;
 if not found then raise exception 'Article task not found' using errcode='22023';end if;
 subject_kind:=case when p_subject in ('process','principle','measure','phenomenon','model','apparatus') then p_subject else vocab->>p_subject end;
 if subject_kind is null then raise exception 'Choose an existing term or label type' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('catalog-term-proposal:'||u::text,0));
 select * into t from catalog_private.term_proposals where user_id=u and request_id=p_request_id;
 if found then
  if t.proposal_type='definition_change' and t.term=p_subject and t.rationale=btrim(coalesce(p_problem,'')) and t.definition=btrim(coalesce(p_suggested,'')) then return catalog_private.term_proposal_view(t,false);end if;
  raise exception 'This request was already used for a different proposal' using errcode='23505';
 end if;
 if (select count(*) from catalog_private.term_proposals where user_id=u and status='pending')>=20 then raise exception 'Too many pending proposals; wait for review' using errcode='22023';end if;
 begin
  insert into catalog_private.term_proposals(user_id,request_id,proposal_type,term,kind,definition,rationale,task_id,article_id)
  values(u,p_request_id,'definition_change',p_subject,subject_kind,btrim(coalesce(p_suggested,'')),btrim(coalesce(p_problem,'')),p_task_id,article) returning * into t;
 exception when unique_violation then
  raise exception 'You already suggested a change to this definition; it is waiting for review' using errcode='23505';
 end;
 return catalog_private.term_proposal_view(t,false);
end $$;
commit;
