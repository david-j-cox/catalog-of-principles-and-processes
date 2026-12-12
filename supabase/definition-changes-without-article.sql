-- Definition change suggestions from the Terms page (David, 2026-12-12): a signed-in
-- person may suggest a change to a term or label type without an open article.
-- Same signature, grants and duplicate rule; article stays empty for these.
begin;
create or replace function public.propose_definition_change(p_subject text,p_problem text,p_suggested text,p_task_id uuid,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.term_proposals;article uuid;vocab jsonb;subject_kind text;
begin
 if p_request_id is null or p_subject is null then raise exception 'Request and subject required' using errcode='22023';end if;
 if p_task_id is not null then
  select ci.article_id,catalog_private.effective_vocabulary((ci.payload->'method_bytes'->>'vocabulary')::jsonb) into article,vocab from catalog_private.validation_tasks vt join catalog_private.coding_items ci on ci.binding_key=vt.binding_key where vt.id=p_task_id and vt.user_id=u;
  if not found then raise exception 'Article task not found' using errcode='22023';end if;
 else
  -- From the Terms page: no article; the subject must be in the current vocabulary.
  select catalog_private.effective_vocabulary((ci.payload->'method_bytes'->>'vocabulary')::jsonb) into vocab from catalog_private.coding_items ci where ci.current order by ci.binding_key limit 1;
 end if;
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
