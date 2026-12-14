-- Moderators may review and decide term proposals and definition-change suggestions
-- (David, 2026-12-14). Previously operator-only. Moderators cannot decide their own; the
-- operator still can. Reviewers see the proposer's display name only. Same signatures/grants.
begin;
create or replace function public.term_proposals(p_status text default 'pending') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_moderator();
begin
 if p_status is null or p_status not in ('pending','accepted','declined') then raise exception 'Unknown status' using errcode='22023';end if;
 return jsonb_build_object('pending_count',(select count(*) from catalog_private.term_proposals where status='pending'),
 'proposals',coalesce((select jsonb_agg(catalog_private.term_proposal_view(t,true) order by t.created_at,t.id) from
 (select * from catalog_private.term_proposals where status=p_status order by created_at,id limit 200) t),'[]'::jsonb));
end $$;

create or replace function public.decide_term_proposal(p_id uuid,p_decision text,p_note text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_moderator();t catalog_private.term_proposals;note text:=nullif(btrim(coalesce(p_note,'')),'');
begin
 if p_decision is null or p_decision not in ('accepted','declined') or length(coalesce(note,''))>1000 then raise exception 'Accept or decline, with an optional note up to 1000 characters' using errcode='22023';end if;
 select * into t from catalog_private.term_proposals where id=p_id for update;
 if not found then raise exception 'Proposal not found' using errcode='22023';end if;
 -- Moderators may not decide their own proposals; the operator may.
 if t.user_id=u and not exists(select 1 from catalog_private.operators o where o.user_id=u) then raise exception 'You cannot decide on your own proposal' using errcode='42501';end if;
 if t.status<>'pending' then
  if t.status=p_decision and t.decided_by=u and t.decision_note is not distinct from note then return catalog_private.term_proposal_view(t,true);end if;
  raise exception 'Proposal already decided' using errcode='23505';
 end if;
 update catalog_private.term_proposals set status=p_decision,decided_by=u,decided_at=clock_timestamp(),decision_note=note where id=t.id returning * into t;
 return catalog_private.term_proposal_view(t,true);
end $$;
commit;
