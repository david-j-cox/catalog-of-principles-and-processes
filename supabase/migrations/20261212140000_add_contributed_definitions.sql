-- Contributed definitions from the literature (David, 2026-12-11/12). A signed-in person
-- adds a definition of a vocabulary term with a structured citation: either a quotation
-- of at most 50 words with a page number, or a paraphrase in their own words. Nothing is
-- public until a moderator accepts it. The contributor's name is shown only if they
-- opted into public credit. The citation is filled from a DOI or ISBN in the browser,
-- but the contributor types the definition; nothing is extracted from the source.
begin;
create table catalog_private.contributed_definitions(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 term text not null check(length(term) between 1 and 500),
 form text not null check(form in ('quote','paraphrase')),
 body text not null check(length(btrim(body)) between 20 and 1500),
 page text check(page is null or length(page) between 1 and 40),
 citation jsonb not null check(jsonb_typeof(citation)='object'),
 status text not null default 'pending' check(status in ('pending','accepted','declined')),
 decision_note text check(decision_note is null or length(decision_note)<=2000),
 decided_by uuid references auth.users(id) on delete set null,
 decided_at timestamptz,
 created_at timestamptz not null default now(),
 unique(user_id,request_id),
 check(form<>'quote' or (page is not null and array_length(regexp_split_to_array(btrim(body),'\s+'),1)<=50)),
 check(form<>'paraphrase' or array_length(regexp_split_to_array(btrim(body),'\s+'),1)<=150));
alter table catalog_private.contributed_definitions enable row level security;
revoke all on catalog_private.contributed_definitions from public,anon,authenticated;
create index contributed_definitions_status on catalog_private.contributed_definitions(status,created_at);

-- Citation fields kept: type, authors, year, title, container (journal or book title),
-- publisher, volume, issue, pages, doi, isbn, url. Anything else is dropped.
create function catalog_private.clean_citation(c jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare out jsonb:='{}'::jsonb;k text;v jsonb;
begin
 if jsonb_typeof(c) is distinct from 'object' then raise exception 'Citation required' using errcode='22023';end if;
 for k,v in select key,value from jsonb_each(c) loop
  if k not in ('type','authors','year','title','container','publisher','volume','issue','pages','doi','isbn','url') then continue;end if;
  if jsonb_typeof(v)<>'string' or length(v#>>'{}')>600 or v#>>'{}' ~ '[[:cntrl:]]' then raise exception 'Citation field % is invalid',k using errcode='22023';end if;
  if btrim(v#>>'{}')<>'' then out:=out||jsonb_build_object(k,btrim(v#>>'{}'));end if;
 end loop;
 if coalesce(out->>'type','') not in ('article','book','chapter','other') then raise exception 'Choose a source type' using errcode='22023';end if;
 if length(coalesce(out->>'authors',''))<2 or coalesce(out->>'year','') !~ '^(1[5-9]|20)[0-9]{2}$' or length(coalesce(out->>'title',''))<2 then
  raise exception 'Citation needs authors, a four-digit year and a title' using errcode='22023';end if;
 if out ? 'doi' and out->>'doi' !~* '^10\.[0-9]{4,9}/\S+$' then raise exception 'DOI must look like 10.xxxx/...' using errcode='22023';end if;
 if out ? 'url' and out->>'url' !~* '^https?://' then raise exception 'Link must start with http:// or https://' using errcode='22023';end if;
 return out;
end $$;

create function catalog_private.contributed_definition_view(d catalog_private.contributed_definitions,private boolean) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',d.id,'term',d.term,'form',d.form,'body',d.body,'page',d.page,'citation',d.citation,'status',d.status,'created_at',d.created_at,'decided_at',d.decided_at,
  'contributor',(select case when p.public_credit and btrim(p.display_name)<>'' then p.display_name end from catalog_private.profiles p where p.user_id=d.user_id))
  || case when private then jsonb_build_object('decision_note',d.decision_note) else '{}'::jsonb end
$$;
revoke all on function catalog_private.clean_citation(jsonb),catalog_private.contributed_definition_view(catalog_private.contributed_definitions,boolean) from public,anon,authenticated;

create function public.contribute_definition(p_term text,p_form text,p_body text,p_page text,p_citation jsonb,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();d catalog_private.contributed_definitions;vocab jsonb;cite jsonb;
begin
 if p_request_id is null or p_term is null or p_form is null or p_body is null then raise exception 'Term, form, definition and request are required' using errcode='22023';end if;
 select catalog_private.effective_vocabulary((ci.payload->'method_bytes'->>'vocabulary')::jsonb) into vocab from catalog_private.coding_items ci where ci.current order by ci.binding_key limit 1;
 if vocab->>p_term is null then raise exception 'Choose an existing term' using errcode='22023';end if;
 if p_form not in ('quote','paraphrase') then raise exception 'Choose quotation or paraphrase' using errcode='22023';end if;
 if p_form='quote' and coalesce(btrim(p_page),'')='' then raise exception 'A quotation needs a page number' using errcode='22023';end if;
 if p_form='quote' and array_length(regexp_split_to_array(btrim(p_body),'\s+'),1)>50 then raise exception 'Quotations are limited to 50 words; paraphrase longer definitions' using errcode='22023';end if;
 cite:=catalog_private.clean_citation(p_citation);
 perform pg_advisory_xact_lock(hashtextextended('catalog-contributed-definition:'||u::text,0));
 select * into d from catalog_private.contributed_definitions where user_id=u and request_id=p_request_id;
 if found then
  if d.term=p_term and d.form=p_form and d.body=btrim(p_body) and d.citation=cite then return catalog_private.contributed_definition_view(d,true);end if;
  raise exception 'This request was already used for a different definition' using errcode='23505';
 end if;
 if (select count(*) from catalog_private.contributed_definitions where user_id=u and status='pending')>=20 then raise exception 'Too many definitions waiting for review; wait for a decision' using errcode='22023';end if;
 insert into catalog_private.contributed_definitions(user_id,request_id,term,form,body,page,citation)
 values(u,p_request_id,p_term,p_form,btrim(p_body),nullif(btrim(coalesce(p_page,'')),''),cite) returning * into d;
 return catalog_private.contributed_definition_view(d,true);
end $$;

create function public.my_contributed_definitions() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=catalog_private.require_user();
begin
 return coalesce((select jsonb_agg(catalog_private.contributed_definition_view(d,true) order by d.created_at desc) from catalog_private.contributed_definitions d where d.user_id=u),'[]'::jsonb);
end $$;

create function public.accepted_definitions() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(catalog_private.contributed_definition_view(d,false) order by d.term,d.decided_at),'[]'::jsonb)
 from catalog_private.contributed_definitions d where d.status='accepted'
$$;

create function public.contributed_definitions_review(p_status text default 'pending') returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform catalog_private.require_moderator();
 if p_status not in ('pending','accepted','declined') then raise exception 'Unknown status' using errcode='22023';end if;
 return jsonb_build_object('pending_count',(select count(*) from catalog_private.contributed_definitions where status='pending'),
  'definitions',coalesce((select jsonb_agg(catalog_private.contributed_definition_view(d,true) order by d.created_at) from catalog_private.contributed_definitions d where d.status=p_status),'[]'::jsonb));
end $$;

create function public.decide_contributed_definition(p_id uuid,p_decision text,p_note text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=catalog_private.require_moderator();d catalog_private.contributed_definitions;
begin
 if p_decision not in ('accepted','declined') then raise exception 'Choose accept or decline' using errcode='22023';end if;
 if p_note is not null and length(p_note)>2000 then raise exception 'Note is too long' using errcode='22023';end if;
 select * into d from catalog_private.contributed_definitions where id=p_id for update;
 if not found then raise exception 'Definition not found' using errcode='22023';end if;
 -- Moderators may not decide their own contributions; the operator may (sole reviewer during the pilot).
 if d.user_id=u and not exists(select 1 from catalog_private.operators o where o.user_id=u) then raise exception 'You cannot decide on your own contribution' using errcode='42501';end if;
 if d.status<>'pending' then
  if d.status=p_decision then return catalog_private.contributed_definition_view(d,true);end if;
  raise exception 'This definition was already decided' using errcode='40001';
 end if;
 update catalog_private.contributed_definitions set status=p_decision,decision_note=nullif(btrim(coalesce(p_note,'')),''),decided_by=u,decided_at=now() where id=p_id returning * into d;
 return catalog_private.contributed_definition_view(d,true);
end $$;

revoke all on function public.contribute_definition(text,text,text,text,jsonb,uuid),public.my_contributed_definitions(),public.accepted_definitions(),
 public.contributed_definitions_review(text),public.decide_contributed_definition(uuid,text,text) from public,anon,authenticated;
grant execute on function public.contribute_definition(text,text,text,text,jsonb,uuid),public.my_contributed_definitions(),
 public.contributed_definitions_review(text),public.decide_contributed_definition(uuid,text,text) to authenticated;
grant execute on function public.accepted_definitions() to anon,authenticated;
commit;
