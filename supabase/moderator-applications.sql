-- Local candidate. Bootstrap operator access from an independently verified Auth
-- UUID, never an email string, application text or user_metadata.
begin;
create table catalog_private.operators (user_id uuid primary key references auth.users(id) on delete cascade,assigned_at timestamptz not null default clock_timestamp());
create table catalog_private.moderator_applications (
 id uuid primary key default gen_random_uuid(),user_id uuid not null unique references auth.users(id) on delete cascade,
 request_id uuid not null,statement text not null check(length(btrim(statement)) between 30 and 3000),
 status text not null default 'pending' check(status in ('pending','approved','declined')),
 created_at timestamptz not null default clock_timestamp(),decided_by uuid,decided_at timestamptz,decision_note text,
 check ((status='pending' and decided_by is null and decided_at is null and decision_note is null)
 or (status<>'pending' and decided_by is not null and decided_at is not null and length(btrim(decision_note)) between 10 and 1000))
);
create table catalog_private.moderator_role_events (
 id uuid primary key default gen_random_uuid(),actor_id uuid not null,target_id uuid not null,
 application_id uuid not null,action text not null check(action in ('approved','declined','revoked')),
 note text not null,created_at timestamptz not null default clock_timestamp()
);
create trigger moderator_role_events_immutable before update or delete on catalog_private.moderator_role_events for each row execute function catalog_private.immutable_row();
alter table catalog_private.operators enable row level security;
alter table catalog_private.moderator_applications enable row level security;
alter table catalog_private.moderator_role_events enable row level security;
revoke all on catalog_private.operators,catalog_private.moderator_applications,catalog_private.moderator_role_events from public,anon,authenticated;
create function catalog_private.require_operator() returns uuid language plpgsql set search_path='' as $$
declare u uuid:=catalog_private.require_user();
begin
 perform 1 from catalog_private.operators where user_id=u for share;
 if not found then raise exception 'Operator access required' using errcode='42501';end if;return u;
end $$;
create or replace function catalog_private.require_moderator() returns uuid language plpgsql stable set search_path='' as $$
declare u uuid:=catalog_private.require_user();
begin
 if not exists(select 1 from catalog_private.moderators where user_id=u) and not exists(select 1 from catalog_private.operators where user_id=u)
 then raise exception 'Moderator role required' using errcode='42501';end if;return u;
end $$;
create or replace function public.catalog_session_profile() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();result jsonb;
begin
 select jsonb_build_object('display_name',coalesce(p.display_name,''),'public_credit',coalesce(p.public_credit,false),
 'role',case when exists(select 1 from catalog_private.operators where user_id=u) then 'admin'
 when exists(select 1 from catalog_private.moderators where user_id=u) then 'moderator' else 'contributor' end)
 into result from (select 1) anchor left join catalog_private.profiles p on p.user_id=u;return result;
end $$;
create function catalog_private.moderator_application_view(a catalog_private.moderator_applications) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',a.id,'statement',a.statement,'status',a.status,'created_at',a.created_at,
 'decision_note',a.decision_note,'decided_at',a.decided_at,
 'display_name',(select p.display_name from catalog_private.profiles p where p.user_id=a.user_id),
 'active',exists(select 1 from catalog_private.moderators m where m.user_id=a.user_id))
$$;
create function public.my_moderator_application() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();a catalog_private.moderator_applications;
begin
 select * into a from catalog_private.moderator_applications where user_id=u;
 if not found then return null;end if;return catalog_private.moderator_application_view(a);
end $$;
create function public.apply_to_moderate(p_statement text,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();a catalog_private.moderator_applications;
begin
 if p_request_id is null or p_statement is null or length(btrim(p_statement)) not between 30 and 3000 then raise exception 'Request ID and 30..3000 character statement required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('catalog-moderator-application:'||u::text,0));
 select * into a from catalog_private.moderator_applications where user_id=u;
 if found then
  if a.request_id=p_request_id and a.statement=p_statement then return catalog_private.moderator_application_view(a);end if;
  raise exception 'An application already exists; contact the operator for reconsideration' using errcode='23505';
 end if;
 if exists(select 1 from catalog_private.moderators where user_id=u) or exists(select 1 from catalog_private.operators where user_id=u) then raise exception 'You already have a moderation role' using errcode='22023';end if;
 insert into catalog_private.moderator_applications(user_id,request_id,statement) values(u,p_request_id,p_statement) returning * into a;
 return catalog_private.moderator_application_view(a);
end $$;
create function public.moderator_applications(p_after_id uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_operator();rows jsonb;cursor_id uuid;
begin
 select coalesce(jsonb_agg(catalog_private.moderator_application_view(a) order by a.id),'[]'::jsonb) into rows from
 (select * from catalog_private.moderator_applications where p_after_id is null or id>p_after_id order by id limit 50)a;
 if jsonb_array_length(rows)=50 then
  cursor_id:=(rows->49->>'id')::uuid;
  if not exists(select 1 from catalog_private.moderator_applications where id>cursor_id) then cursor_id:=null;end if;
 end if;
 return jsonb_build_object('applications',rows,'next_cursor',cursor_id);
end $$;
create function public.decide_moderator_application(p_application_id uuid,p_decision text,p_note text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_operator();a catalog_private.moderator_applications;
begin
 if p_decision is null or p_decision not in ('approved','declined') or p_note is null or length(btrim(p_note)) not between 10 and 1000 then raise exception 'Decision and 10..1000 character rationale required' using errcode='22023';end if;
 select * into a from catalog_private.moderator_applications where id=p_application_id for update;
 if not found then raise exception 'Application not found' using errcode='22023';end if;
 if a.user_id=u then raise exception 'Cannot decide own application' using errcode='42501';end if;
 if a.status<>'pending' then
  if a.status=p_decision and a.decision_note=p_note and a.decided_by=u then return catalog_private.moderator_application_view(a);end if;
  raise exception 'Application already decided' using errcode='23505';
 end if;
 update catalog_private.moderator_applications set status=p_decision,decided_by=u,decided_at=clock_timestamp(),decision_note=p_note where id=a.id returning * into a;
 if p_decision='approved' then insert into catalog_private.moderators(user_id) values(a.user_id) on conflict do nothing;end if;
 insert into catalog_private.moderator_role_events(actor_id,target_id,application_id,action,note) values(u,a.user_id,a.id,p_decision,p_note);
 return catalog_private.moderator_application_view(a);
end $$;
create function public.revoke_catalog_moderator(p_application_id uuid,p_note text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_operator();a catalog_private.moderator_applications;
begin
 if p_note is null or length(btrim(p_note)) not between 10 and 1000 then raise exception '10..1000 character rationale required' using errcode='22023';end if;
 select * into a from catalog_private.moderator_applications where id=p_application_id for update;
 if not found or a.status<>'approved' then raise exception 'Approved application required' using errcode='22023';end if;
 if exists(select 1 from catalog_private.operators where user_id=a.user_id) then raise exception 'Cannot revoke an operator through moderator management' using errcode='42501';end if;
 delete from catalog_private.moderators where user_id=a.user_id;
 if found then insert into catalog_private.moderator_role_events(actor_id,target_id,application_id,action,note) values(u,a.user_id,a.id,'revoked',p_note);end if;
 return catalog_private.moderator_application_view(a);
end $$;
revoke execute on function catalog_private.require_operator(),catalog_private.moderator_application_view(catalog_private.moderator_applications) from public,anon,authenticated;
revoke all on function public.my_moderator_application(),public.apply_to_moderate(text,uuid),public.moderator_applications(uuid),public.decide_moderator_application(uuid,text,text),public.revoke_catalog_moderator(uuid,text) from public,anon,authenticated;
grant execute on function public.my_moderator_application(),public.apply_to_moderate(text,uuid),public.moderator_applications(uuid),public.decide_moderator_application(uuid,text,text),public.revoke_catalog_moderator(uuid,text) to authenticated;
commit;
