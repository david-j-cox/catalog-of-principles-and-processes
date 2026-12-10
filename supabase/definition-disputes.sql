-- Reviewers can dispute the definition (coding rules) of an existing term or label type.
-- Disputes share the operator's term-proposal queue and never change the codebook.
begin;
alter table catalog_private.term_proposals add column proposal_type text not null default 'new_term' check(proposal_type in ('new_term','definition_change'));
alter table catalog_private.term_proposals drop constraint term_proposals_definition_check;
alter table catalog_private.term_proposals add constraint term_proposals_definition_check
 check((proposal_type='new_term' and length(btrim(definition)) between 20 and 2000) or (proposal_type='definition_change' and length(definition)<=2000));
alter table catalog_private.term_proposals drop constraint term_proposals_rationale_check;
alter table catalog_private.term_proposals add constraint term_proposals_rationale_check
 check(length(btrim(rationale)) between (case when proposal_type='new_term' then 30 else 20 end) and 3000);
drop index catalog_private.term_proposals_one_pending;
create unique index term_proposals_one_pending on catalog_private.term_proposals(user_id,proposal_type,lower(btrim(term))) where status='pending';

create or replace function catalog_private.term_proposal_view(t catalog_private.term_proposals,operator boolean) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',t.id,'proposal_type',t.proposal_type,'term',t.term,'kind',t.kind,'definition',t.definition,'rationale',t.rationale,
 'similar_terms',to_jsonb(t.similar_terms),'status',t.status,'created_at',t.created_at,'decided_at',t.decided_at,'decision_note',t.decision_note,
 'article_title',(select a.data->>'title' from catalog_private.articles a where a.id=t.article_id))
 || case when operator then jsonb_build_object('proposer',coalesce((select p.display_name from catalog_private.profiles p where p.user_id=t.user_id and btrim(coalesce(p.display_name,''))<>''),'Unnamed contributor'))
 else '{}'::jsonb end
$$;

-- p_subject is a vocabulary term from the reviewer's own task, or one of the five label types.
create function public.propose_definition_change(p_subject text,p_problem text,p_suggested text,p_task_id uuid,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.term_proposals;article uuid;vocab jsonb;subject_kind text;
begin
 if p_request_id is null or p_task_id is null or p_subject is null then raise exception 'Request, task and subject required' using errcode='22023';end if;
 select ci.article_id,(ci.payload->'method_bytes'->>'vocabulary')::jsonb into article,vocab from catalog_private.validation_tasks vt join catalog_private.coding_items ci on ci.binding_key=vt.binding_key where vt.id=p_task_id and vt.user_id=u;
 if not found then raise exception 'Article task not found' using errcode='22023';end if;
 subject_kind:=case when p_subject in ('process','principle','measure','phenomenon','model') then p_subject else vocab->>p_subject end;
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
revoke all on function public.propose_definition_change(text,text,text,uuid,uuid) from public,anon;
grant execute on function public.propose_definition_change(text,text,text,uuid,uuid) to authenticated;
commit;
