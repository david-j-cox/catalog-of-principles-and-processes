-- Reviewer-proposed vocabulary terms. A proposal never changes the vocabulary, the
-- catalog or any AI/human assessment; it only records a request for operator review.
begin;
create table catalog_private.term_proposals (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 term text not null check(length(btrim(term)) between 2 and 120),
 kind text not null check(kind in ('process','principle','measure','phenomenon','model')),
 definition text not null check(length(btrim(definition)) between 20 and 2000),
 rationale text not null check(length(btrim(rationale)) between 30 and 3000),
 similar_terms text[] not null default '{}' check(cardinality(similar_terms)<=10),
 task_id uuid,
 article_id uuid references catalog_private.articles(id),
 status text not null default 'pending' check(status in ('pending','accepted','declined')),
 created_at timestamptz not null default clock_timestamp(),
 decided_by uuid,decided_at timestamptz,decision_note text check(decision_note is null or length(decision_note)<=1000),
 unique(user_id,request_id),
 check ((status='pending' and decided_by is null and decided_at is null) or (status<>'pending' and decided_by is not null and decided_at is not null))
);
create unique index term_proposals_one_pending on catalog_private.term_proposals(user_id,lower(btrim(term))) where status='pending';
create index term_proposals_status on catalog_private.term_proposals(status,created_at,id);
alter table catalog_private.term_proposals enable row level security;
revoke all on catalog_private.term_proposals from public,anon,authenticated;

create function catalog_private.term_proposal_view(t catalog_private.term_proposals,operator boolean) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',t.id,'term',t.term,'kind',t.kind,'definition',t.definition,'rationale',t.rationale,
 'similar_terms',to_jsonb(t.similar_terms),'status',t.status,'created_at',t.created_at,'decided_at',t.decided_at,'decision_note',t.decision_note,
 'article_title',(select a.data->>'title' from catalog_private.articles a where a.id=t.article_id))
 || case when operator then jsonb_build_object('proposer',coalesce((select p.display_name from catalog_private.profiles p where p.user_id=t.user_id and btrim(coalesce(p.display_name,''))<>''),'Unnamed contributor'))
 else '{}'::jsonb end
$$;

create function public.propose_term(p_term text,p_kind text,p_definition text,p_rationale text,p_similar_terms text[],p_task_id uuid,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();t catalog_private.term_proposals;article uuid;near_terms text[];
begin
 if p_request_id is null then raise exception 'Request ID required' using errcode='22023';end if;
 near_terms:=coalesce((select array_agg(distinct btrim(x) order by btrim(x)) from unnest(coalesce(p_similar_terms,'{}'::text[])) x where btrim(x)<>''),'{}'::text[]);
 if p_task_id is not null then
  select ci.article_id into article from catalog_private.validation_tasks vt join catalog_private.coding_items ci on ci.binding_key=vt.binding_key where vt.id=p_task_id and vt.user_id=u;
  if not found then raise exception 'Article task not found' using errcode='22023';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('catalog-term-proposal:'||u::text,0));
 select * into t from catalog_private.term_proposals where user_id=u and request_id=p_request_id;
 if found then
  if t.term=btrim(p_term) and t.kind=p_kind and t.definition=btrim(p_definition) and t.rationale=btrim(p_rationale) then return catalog_private.term_proposal_view(t,false);end if;
  raise exception 'This request was already used for a different proposal' using errcode='23505';
 end if;
 if (select count(*) from catalog_private.term_proposals where user_id=u and status='pending')>=20 then raise exception 'Too many pending proposals; wait for review' using errcode='22023';end if;
 begin
  insert into catalog_private.term_proposals(user_id,request_id,term,kind,definition,rationale,similar_terms,task_id,article_id)
  values(u,p_request_id,btrim(p_term),p_kind,btrim(p_definition),btrim(p_rationale),near_terms,p_task_id,article) returning * into t;
 exception when unique_violation then
  raise exception 'You already proposed this term; it is waiting for review' using errcode='23505';
 end;
 return catalog_private.term_proposal_view(t,false);
end $$;

create function public.my_term_proposals() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();
begin
 return coalesce((select jsonb_agg(catalog_private.term_proposal_view(t,false) order by t.created_at desc,t.id) from
 (select * from catalog_private.term_proposals where user_id=u order by created_at desc,id limit 100) t),'[]'::jsonb);
end $$;

create function public.term_proposals(p_status text default 'pending') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_operator();
begin
 if p_status is null or p_status not in ('pending','accepted','declined') then raise exception 'Unknown status' using errcode='22023';end if;
 return jsonb_build_object('pending_count',(select count(*) from catalog_private.term_proposals where status='pending'),
 'proposals',coalesce((select jsonb_agg(catalog_private.term_proposal_view(t,true) order by t.created_at,t.id) from
 (select * from catalog_private.term_proposals where status=p_status order by created_at,id limit 200) t),'[]'::jsonb));
end $$;

create function public.decide_term_proposal(p_id uuid,p_decision text,p_note text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_operator();t catalog_private.term_proposals;note text:=nullif(btrim(coalesce(p_note,'')),'');
begin
 if p_decision is null or p_decision not in ('accepted','declined') or length(coalesce(note,''))>1000 then raise exception 'Accept or decline, with an optional note up to 1000 characters' using errcode='22023';end if;
 select * into t from catalog_private.term_proposals where id=p_id for update;
 if not found then raise exception 'Proposal not found' using errcode='22023';end if;
 if t.status<>'pending' then
  if t.status=p_decision and t.decided_by=u and t.decision_note is not distinct from note then return catalog_private.term_proposal_view(t,true);end if;
  raise exception 'Proposal already decided' using errcode='23505';
 end if;
 update catalog_private.term_proposals set status=p_decision,decided_by=u,decided_at=clock_timestamp(),decision_note=note where id=t.id returning * into t;
 return catalog_private.term_proposal_view(t,true);
end $$;

revoke execute on function catalog_private.term_proposal_view(catalog_private.term_proposals,boolean) from public,anon,authenticated;
revoke all on function public.propose_term(text,text,text,text,text[],uuid,uuid),public.my_term_proposals(),public.term_proposals(text),public.decide_term_proposal(uuid,text,text) from public,anon;
grant execute on function public.propose_term(text,text,text,text,text[],uuid,uuid),public.my_term_proposals(),public.term_proposals(text),public.decide_term_proposal(uuid,text,text) to authenticated;
commit;
