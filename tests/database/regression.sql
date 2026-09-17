\set ON_ERROR_STOP on
begin;
create function pg_temp.assert(p_ok boolean, p_label text) returns void
language plpgsql as $$ begin
  if p_ok is distinct from true then raise exception 'FAIL: %',p_label; end if;
  raise notice 'PASS: %',p_label;
end $$;
create function pg_temp.expect_error(p_sql text,p_state text,p_label text) returns void
language plpgsql as $$ declare got text; begin
  begin execute p_sql;
  exception when others then
    get stacked diagnostics got = returned_sqlstate;
    if got <> p_state then raise exception 'FAIL: % expected %, got %: %',p_label,p_state,got,sqlerrm; end if;
    raise notice 'PASS: % [%]',p_label,got;
    return;
  end;
  raise exception 'FAIL: % unexpectedly succeeded',p_label;
end $$;
create function pg_temp.login(p_user integer) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',
    case when p_user is null then null else '10000000-0000-0000-0000-' || lpad(p_user::text,12,'0') end,
    'user_metadata',jsonb_build_object('role','moderator','display_name','FORGED PRIVATE NAME'))::text,true)::text;
$$;
create function pg_temp.evidence(p_basis text default 'full_text') returns jsonb language sql as $$
  select jsonb_build_object('basis',p_basis,'locator','p. 2, Table 1','source_url','https://example.org/paper','rationale','Checked against the source.');
$$;
create function pg_temp.submit(p_user integer,p_kind text default 'review',p_patch jsonb default '{}',
  p_outcome text default 'agree',p_version integer default 1,p_request integer default null) returns uuid
language plpgsql as $$ declare result jsonb; begin
  perform pg_temp.login(p_user);
  result := public.submit_proposal(case when p_kind = 'new' then null else '20000000-0000-0000-0000-000000000001'::uuid end,
    case when p_kind = 'new' then null else p_version end,p_kind,p_patch,pg_temp.evidence(),p_outcome,
    case when p_request is null then gen_random_uuid() else ('30000000-0000-0000-0000-'||lpad(p_request::text,12,'0'))::uuid end);
  return (result->>'id')::uuid;
end $$;

insert into auth.users(id,email,raw_user_meta_data)
  select ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'secret-'||n||'@example.org','{"role":"moderator"}'
  from generate_series(1,12) n;
insert into catalog_private.moderators(user_id) values ('10000000-0000-0000-0000-000000000010');
update auth.users set is_anonymous=true where id='10000000-0000-0000-0000-000000000012';
select pg_temp.assert(catalog_private.seed_catalog('[
  {"id":"20000000-0000-0000-0000-000000000001","title":"Catalog test paper","authors":["Citation Author"],"journal":"JEAB","year":2000,
   "volume":null,"issue":"1-2","pages":"1-5","url":"https://example.org/paper","abstract":"AbstractNeedle 100% literal_under",
   "process":["Extinction"],"processes":["ScheduleNeedle"],"principles":["Reinforcement"],"static-equation":"EquationNeedle = 2",
   "signoffs":["LegacySecret","legacysecret","Other legacy"],"reviewed":true,"correctors":["Private corrector"],
   "review-history":[{"signoffs":["Historic person"]}],"contributor":"Legacy credited person",
   "source":{"citation":"SourceAuditNeedle"},"ai-provenance":{"model":"Imported model","basis":"metadata"},
   "ai-reviewed":true,"ai-signoffs":1,"needs-human":false,"doi":"10.1234/doiNeedle"},
  {"id":"20000000-0000-0000-0000-000000000002","title":"ExcludedNeedle","authors":[],"journal":"JEAB","year":2001,"url":"https://example.org/hidden","excluded":"other"},
  {"id":"20000000-0000-0000-0000-000000000003","title":"Visible second paper","authors":[],"journal":"BP","year":2020,"url":"http://example.org/second"}
]')->>'inserted' = '3','trusted seed creates articles');
select pg_temp.assert((select count(*) = 3 from catalog_private.revisions),'seed creates immutable revisions');
select pg_temp.expect_error($q$select catalog_private.seed_catalog('[{"id":"20000000-0000-0000-0000-000000000003","title":"Changed","authors":[],"journal":"BP","year":2020,"url":"http://example.org/second"}]')$q$,'23505','import cannot overwrite');
select pg_temp.assert(catalog_private.seed_catalog('[{"id":"20000000-0000-0000-0000-000000000003","title":"Visible second paper","authors":[],"journal":"BP","year":2020,"url":"http://example.org/second"}]')->>'skipped' = '1','exact seed retry skips');
select pg_temp.expect_error($q$update catalog_private.revisions set data = '{}' $q$,'55000','approved revisions are immutable');

select pg_temp.assert((select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='catalog_private' and c.relkind='r'),'RLS on every private table');
select pg_temp.assert((select bool_and(p.proconfig @> array['search_path=""']) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef),'all public definer functions use empty search_path');
select pg_temp.assert((select bool_and(not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE'))
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='catalog_private'),'private functions not executable by clients');

set local role anon;
select pg_temp.assert(jsonb_array_length(public.catalog_index())=2,'anon reads only nonexcluded index');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000002') is null,'excluded detail absent');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000099') is null,'unknown detail is null');
select pg_temp.assert((public.catalog_article('20000000-0000-0000-0000-000000000001')->>'legacy_review_count')::int=3
  and public.catalog_article('20000000-0000-0000-0000-000000000001')->'signoffs'='[]'
  and public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviewed'='false','legacy markers never count as new reviews');
select pg_temp.assert(not exists(select 1 from jsonb_array_elements(public.catalog_index()) a
  where a ?| array['abstract','static-equation','recursive-equation','legacy_provenance','correctors','review-history','excluded']), 'index projection omits long/private fields');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'legacy_signoffs'='["LegacySecret","legacysecret","Other legacy"]','public detail preserves raw legacy attribution separately');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'needs-human'='false','unreviewed alone does not request human attention');
select pg_temp.assert(jsonb_array_length(public.catalog_search('abstractneedle'))=1,'search finds abstracts case insensitively');
select pg_temp.assert(jsonb_array_length(public.catalog_search('EQUATIONNEEDLE'))=1,'search finds equations');
select pg_temp.assert(jsonb_array_length(public.catalog_search('scheduleneedle'))=1,'search finds processes');
select pg_temp.assert(jsonb_array_length(public.catalog_search('doineedle'))=1,'search finds DOI');
select pg_temp.assert(public.catalog_search('LegacySecret')='[]','search excludes private provenance');
select pg_temp.assert(public.catalog_search('SourceAuditNeedle')='[]','search excludes public audit provenance');
select pg_temp.assert(public.catalog_search('excludedneedle')='[]','search excludes hidden records');
select pg_temp.assert(public.catalog_search('%')='["20000000-0000-0000-0000-000000000001"]','search percent is literal');
select pg_temp.assert(public.catalog_search('_')='["20000000-0000-0000-0000-000000000001"]','search underscore is literal');
select pg_temp.assert(jsonb_array_length(public.catalog_search(''))=2,'empty search returns visible IDs');
select pg_temp.expect_error($q$select public.catalog_search(repeat('x',201))$q$,'22023','search query cap');
select pg_temp.expect_error($q$select public.catalog_search(null)$q$,'22023','search null rejected');
select pg_temp.expect_error($q$select * from catalog_private.articles$q$,'42501','anon cannot read tables');
select pg_temp.expect_error($q$select catalog_private.seed_catalog('[]')$q$,'42501','anon cannot import');
select pg_temp.expect_error($q$select public.my_proposals()$q$,'42501','anon cannot read proposals');
select pg_temp.expect_error($q$select public.catalog_session_profile()$q$,'42501','anon cannot read session profile');
select pg_temp.expect_error($q$select public.update_catalog_profile('Forgery',true)$q$,'42501','anon cannot write profile');
select pg_temp.expect_error($q$select public.submit_proposal(null,null,'new','{}','{}',null,gen_random_uuid())$q$,'42501','anon cannot submit');
reset role;

set local role authenticated;
select pg_temp.login(null);
select pg_temp.expect_error($q$select public.my_proposals()$q$,'42501','authenticated role without auth.uid denied');
select pg_temp.login(99);
select pg_temp.expect_error($q$select public.catalog_session_profile()$q$,'42501','unknown auth identity denied');
select pg_temp.login(12);
select pg_temp.expect_error($q$select public.catalog_session_profile()$q$,'42501','anonymous auth identity cannot get signed-in profile');
select pg_temp.expect_error($q$select public.update_catalog_profile('Anonymous name',true)$q$,'42501','anonymous auth identity cannot update profile');
select pg_temp.expect_error($q$select public.my_proposals()$q$,'42501','anonymous auth identity cannot read own queue');
select pg_temp.expect_error($q$select pg_temp.submit(12)$q$,'42501','anonymous auth identity cannot submit directly');
select pg_temp.login(1);
select pg_temp.assert(public.catalog_session_profile()='{"display_name":"","public_credit":false,"role":"contributor"}', 'editable metadata cannot grant moderator role');
select pg_temp.expect_error($q$select public.moderation_queue()$q$,'42501','contributor cannot read moderation queue');
select pg_temp.expect_error($q$select public.decide_proposal(gen_random_uuid(),'accept','')$q$,'42501','contributor cannot decide');
select pg_temp.expect_error($q$select * from catalog_private.proposals$q$,'42501','clients cannot directly read proposals');
select pg_temp.expect_error($q$insert into catalog_private.moderators(user_id) values(auth.uid())$q$,'42501','clients cannot assign roles');
select pg_temp.expect_error($q$update catalog_private.profiles set public_credit=true$q$,'42501','clients cannot directly write profiles');
select pg_temp.expect_error($q$update catalog_private.proposals set patch='{}'$q$,'42501','clients cannot edit proposals');
select pg_temp.expect_error($q$select public.update_catalog_profile(repeat('x',101),true)$q$,'22023','profile length cap');
select pg_temp.expect_error($q$select public.update_catalog_profile('',true)$q$,'22023','public profile requires name');
select pg_temp.expect_error($q$select public.update_catalog_profile('Name',null)$q$,'22023','profile opt-in cannot be null');
select public.update_catalog_profile('Private reviewer name',false);
do $$ declare field text; begin
  foreach field in array array['id','_version','version','signoffs','reviewed','review-history','correctors','role','user_id',
    'reviewer','contributor','ai-reviewed','ai-signoffs','legacy_review_count','excluded','equation-provenance','unknown'] loop
    perform pg_temp.expect_error(format('select pg_temp.submit(1,''edit'',%L::jsonb,null)',jsonb_build_object(field,'forged')),'22023','reject protected patch field '||field);
  end loop;
end $$;
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','[]',null)$q$,'22023','patch must be object');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit',null,null)$q$,'22023','patch cannot be SQL null');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','{"title":null}',null)$q$,'22023','title cannot be JSON null');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','{"authors":[1]}',null)$q$,'22023','array entries must be strings');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','{"authors":{}}',null)$q$,'22023','authors must be array');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','{"year":2000.5}',null)$q$,'22023','year must be integer');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','{"url":"javascript:alert(1)"}',null)$q$,'22023','unsafe citation URL rejected');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit',jsonb_build_object('title',repeat('x',2001)),null)$q$,'22023','title length cap');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','{"title":"Catalog test paper"}',null)$q$,'22023','no-op edit rejected');
select pg_temp.expect_error($q$select pg_temp.submit(1,'review','{"title":"change"}','agree')$q$,'22023','review cannot mutate content');
select pg_temp.expect_error($q$select pg_temp.submit(1,'review','{}',null)$q$,'22023','review requires outcome');
select pg_temp.expect_error($q$select pg_temp.submit(1,'edit','{"title":"change"}','agree')$q$,'22023','edits cannot claim review outcome');
select pg_temp.expect_error($q$select pg_temp.submit(1,'new','{"title":"Incomplete"}',null)$q$,'22023','new articles require citation fields');
do $$ declare ev jsonb; begin
  for ev in select e from (values
    ('[]'::jsonb),('{}'::jsonb),('null'::jsonb),(pg_temp.evidence('abstract')),
    (pg_temp.evidence()||'{"locator":" "}'),(pg_temp.evidence()||'{"rationale":" "}'),
    (pg_temp.evidence()||'{"basis":"guess"}'),(pg_temp.evidence()||'{"source_url":"file:///secret"}'),
    (pg_temp.evidence()||'{"source_url":"https://"}'),(pg_temp.evidence()||'{"reviewer":"forged"}'),
    (pg_temp.evidence()||'{"locator":42}'),(pg_temp.evidence()||jsonb_build_object('rationale',repeat('x',10001)))
  ) bad(e) loop
    perform pg_temp.expect_error(format('select public.submit_proposal(%L,1,''review'',''{}'',%L,''agree'',gen_random_uuid())',
      '20000000-0000-0000-0000-000000000001',ev),'22023','invalid agree evidence '||left(ev::text,80));
  end loop;
end $$;

select pg_temp.submit(1,'review','{}','agree',1,1) as review1 \gset
select pg_temp.assert(pg_temp.submit(1,'review','{}','agree',1,1)=:'review1'::uuid,'same request is idempotent');
select pg_temp.expect_error($q$select pg_temp.submit(1,'review','{}','disagree',1,1)$q$,'22023','same key different content fails');
select pg_temp.expect_error($q$select pg_temp.submit(1,'review','{}','agree',1,2)$q$,'23505','duplicate pending review fails');
select pg_temp.assert(jsonb_array_length(public.my_proposals())=1 and public.my_proposals()->0->>'title'='Catalog test paper','own queue contains title/evidence/patch');
select pg_temp.login(2);
select pg_temp.assert(public.my_proposals()='[]','other user proposals private');
select public.update_catalog_profile('Public reviewer',true);
select pg_temp.submit(2,'review','{}','agree',1,1) as review2 \gset
select pg_temp.submit(3) as review3 \gset
select pg_temp.submit(4,'review','{}','disagree') as disagree \gset
select pg_temp.login(5);
select (public.submit_proposal('20000000-0000-0000-0000-000000000001',1,'review','{}',pg_temp.evidence('not_accessed'),'insufficient',gen_random_uuid())->>'id') as insufficient \gset
select pg_temp.submit(6,'edit','{"pages":"1-6"}',null) as edit1 \gset
select pg_temp.submit(7,'edit','{"pages":"1-7"}',null) as stale_edit \gset
select pg_temp.submit(8) as stale_review \gset
select pg_temp.submit(9,'edit','{"title":"Rejected title"}',null) as reject1 \gset
select pg_temp.submit(10,'edit','{"title":"Self moderated title"}',null) as self_proposal \gset
select pg_temp.login(10);
select pg_temp.assert(jsonb_array_length(public.moderation_queue())=10,'moderator can read pending queue');
select pg_temp.assert((select q->'base_data'->>'pages'='1-5' and q->>'current_version'='1'
  from jsonb_array_elements(public.moderation_queue()) q where q->>'id'=:'edit1'), 'moderation queue exposes immutable base content and current version');
select pg_temp.assert((select q->'can_decide'='false' from jsonb_array_elements(public.moderation_queue()) q
  where q->>'id'=:'self_proposal'),'moderator own proposal explicitly cannot be decided');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'self_proposal'),'42501','self-accept denied');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''reject'',''Checked full text.'')',:'self_proposal'),'42501','self-reject denied');
select public.decide_proposal(:'review1','accept','Internal note secret');
select pg_temp.assert(public.decide_proposal(:'review1','accept','Internal note secret')->>'status'='accepted','same decision retry is idempotent');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''reject'',''Checked full text.'')',:'review1'),'55000','decisions cannot be changed');
select public.decide_proposal(:'disagree','accept','Dissent retained');
select public.decide_proposal(:'insufficient','accept','Insufficient retained');
select public.decide_proposal(:'review2','accept','Checked full text.');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'needs-human'='true','accepted current dissent requests human attention');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviewed'='false','two agrees plus dissent/insufficient do not reach milestone');
select public.decide_proposal(:'review3','accept','Checked full text.');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviewed'='true'
  and jsonb_array_length(public.catalog_article('20000000-0000-0000-0000-000000000001')->'signoffs')=3,'three distinct accepted agrees reach milestone');
select pg_temp.assert(jsonb_array_length(public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviews')=5,'all accepted review outcomes retained');
select public.decide_proposal(:'reject1','reject','Reason visible to submitter');
select pg_temp.login(9);
select pg_temp.assert(public.my_proposals()->0->>'moderator_note'='Reason visible to submitter','submitter sees moderator note');
select pg_temp.login(1);
select pg_temp.assert(pg_temp.submit(1,'review','{}','agree',1,1)=:'review1'::uuid,'accepted request retry is stable');
select pg_temp.expect_error($q$select pg_temp.submit(1)$q$,'23505','accepted review cannot be submitted twice');

set local role anon;
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')::text not like '%Private reviewer name%'
 and public.catalog_article('20000000-0000-0000-0000-000000000001')::text not like '%Internal note secret%'
 and public.catalog_article('20000000-0000-0000-0000-000000000001')::text not like '%secret-1@%'
 and public.catalog_article('20000000-0000-0000-0000-000000000001')::text not like '%FORGED PRIVATE NAME%', 'public detail omits private names, metadata, notes, email');
select pg_temp.assert((select count(*)=1 from jsonb_array_elements(public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviews') r
 where r ? 'display_name'),'only opted-in reviewer has display_name');
select pg_temp.assert(jsonb_array_length(public.catalog_contributors())=1
  and (public.catalog_contributors()->0)-'id'='{"display_name":"Public reviewer","corrections":0,"reviews":1,"submissions":0,"score":1}'
  and public.catalog_contributors()->0->>'id'<>'10000000-0000-0000-0000-000000000002', 'contributor credit uses separate public ID, accepted contributions and opt-in');
select pg_temp.assert(public.catalog_index()::text not like '%10000000-0000-0000%'
  and public.catalog_article('20000000-0000-0000-0000-000000000001')::text not like '%10000000-0000-0000%'
  and public.catalog_contributors()::text not like '%10000000-0000-0000%', 'no auth account UUID in any public projection');
select pg_temp.assert(not exists(select 1 from jsonb_array_elements_text(public.catalog_article('20000000-0000-0000-0000-000000000001')->'signoffs') s
  where not exists(select 1 from jsonb_array_elements(public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviews') r where r->>'id'=s.value)), 'public signoffs are scoped review IDs');
set local role authenticated;
select pg_temp.login(2);
select public.update_catalog_profile('Public reviewer',false);
select pg_temp.assert(public.catalog_contributors()='[]' and not exists(select 1 from jsonb_array_elements(public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviews') r where r ? 'display_name'), 'opt-out removes public name and credit retroactively');
select pg_temp.login(10);
select public.decide_proposal(:'edit1','accept','Corrected pagination');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->>'_version'='2'
 and public.catalog_article('20000000-0000-0000-0000-000000000001')->'signoffs'='[]'
 and public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviewed'='false'
 and public.catalog_article('20000000-0000-0000-0000-000000000001')->'needs-human'='false', 'accepted edit increments version and supersedes current agreement/dissent status');
select pg_temp.assert(jsonb_array_length(public.catalog_article('20000000-0000-0000-0000-000000000001')->'reviews')=5
 and jsonb_array_length(public.catalog_article('20000000-0000-0000-0000-000000000001')->'revisions')=2, 'historical reviews and revision summaries retained');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'stale_edit'),'40001','stale edit acceptance fails');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'stale_review'),'40001','stale review acceptance fails');
select pg_temp.assert((select q->'base_data'->>'pages'='1-5' and q->>'current_version'='2' and q->>'base_version'='1'
  from jsonb_array_elements(public.moderation_queue()) q where q->>'id'=:'stale_edit'), 'stale moderation queue keeps original before data and reports newer current version');
select pg_temp.expect_error($q$select pg_temp.submit(11,'edit','{"pages":"2-8"}',null,1)$q$,'40001','stale edit submission fails');
select pg_temp.expect_error($q$select pg_temp.submit(11,'review','{}','agree',1)$q$,'40001','stale review submission fails');
select pg_temp.assert(pg_temp.submit(1,'review','{}','agree',1,1)=:'review1'::uuid,'original request replay after version advances returns original receipt');
select pg_temp.submit(1,'review','{}','agree',2,100) as version2review \gset
select pg_temp.login(10);
select public.decide_proposal(:'version2review','accept','Checked full text.');
select pg_temp.assert(jsonb_array_length(public.catalog_article('20000000-0000-0000-0000-000000000001')->'signoffs')=1, 'same person can review new version exactly once');
select pg_temp.login(6);
select public.update_catalog_profile('Public contributor',true);
select pg_temp.submit(6,'new','{"title":"New submitted article","authors":["Author"],"year":2026,"journal":"JEAB","url":"https://example.org/new"}',null,1,200) as new_proposal \gset
select pg_temp.assert(public.catalog_contributors()->0->>'score'='1','pending new article earns no credit');
select pg_temp.login(10);
select (public.decide_proposal(:'new_proposal','accept','New article approved')->>'article_id') as new_article \gset
select pg_temp.assert(public.catalog_article(:'new_article')->>'_version'='1' and jsonb_array_length(public.catalog_index())=3,'accept new creates UUID article and first revision');
select pg_temp.login(6);
select pg_temp.assert(pg_temp.submit(6,'new','{"title":"New submitted article","authors":["Author"],"year":2026,"journal":"JEAB","url":"https://example.org/new"}',null,1,200)=:'new_proposal'::uuid,'new request remains idempotent after article assignment');
select pg_temp.assert(public.catalog_contributors()->0->>'score'='2' and public.catalog_contributors()->0->>'corrections'='1'
 and public.catalog_contributors()->0->>'submissions'='1','accepted edit/new credit categories and score');
reset role;
select pg_temp.assert((select data->>'pages'='1-5' from catalog_private.revisions where article_id='20000000-0000-0000-0000-000000000001' and version=1),'old content snapshot preserved');
select pg_temp.expect_error($q$delete from catalog_private.reviews$q$,'55000','accepted reviews immutable');
select pg_temp.expect_error($q$update catalog_private.proposals set patch='{"title":"owner mutation"}' where status='pending'$q$,'55000','proposal payload immutable even for ordinary owner DML');
select pg_temp.assert((select count(*)=2 from catalog_private.proposals where id in (:'stale_edit',:'stale_review') and status='pending'),'failed stale acceptance rolls back decision');

select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->>'contributor'='Legacy credited person'
  and public.catalog_article('20000000-0000-0000-0000-000000000001')->'source'='{"citation":"SourceAuditNeedle"}'
  and public.catalog_article('20000000-0000-0000-0000-000000000001')->'ai-provenance'='{"model":"Imported model","basis":"metadata"}', 'live detail retains selected legacy and AI/source provenance');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'revisions'->0->'data'->>'pages'='1-5'
  and public.catalog_article('20000000-0000-0000-0000-000000000001')->'revisions'->1->'data'->>'pages'='1-6', 'public revisions expose old/new approved data for inspection');

select catalog_private.seed_catalog('[
 {"id":"20000000-0000-0000-0000-000000000011","title":"Legacy duplicate one","authors":[],"journal":"BP","year":2020,"url":"https://example.org/legacy","doi":"10.9999/legacy","excluded":"false"},
 {"id":"20000000-0000-0000-0000-000000000012","title":"Legacy duplicate two","authors":[],"journal":"BP","year":2020,"url":"https://example.org/legacy","doi":"10.9999/legacy","excluded":false},
 {"id":"20000000-0000-0000-0000-000000000013","title":"Fallback labels","authors":[],"journal":"BP","year":2020,"url":"","process":["[\"Alpha\", \"Beta\"]","*Gamma*"],"signoffs":["same","Same","","same"],"needs-human":true}
]');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000011') is null
  and public.catalog_article('20000000-0000-0000-0000-000000000012') is not null,'nonempty false reason excluded, boolean false included');
select pg_temp.assert((select count(*)=2 from catalog_private.articles where data->>'doi'='10.9999/legacy'),'legacy DOI and URL duplicates preserved');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000013')->'processes'='["Alpha","Beta","Gamma"]', 'missing processes uses normalized legacy process fallback');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000013')->>'legacy_review_count'='4'
  and public.catalog_article('20000000-0000-0000-0000-000000000013')->'legacy_signoffs'='["same","Same","","same"]', 'legacy count preserves duplicates and blank markers');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000013')->'needs-human'='true','explicit legacy human-attention flag retained');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'processes'='["ScheduleNeedle"]','explicit processes takes precedence over fallback');

set local role authenticated;
select pg_temp.submit(6,'new','{"title":"Different title","authors":[],"year":2026,"journal":"BP","url":"https://dx.doi.org/10.1234/DOINEEDLE"}',null) as duplicate_doi \gset
select pg_temp.submit(6,'new','{"title":"Different URL title","authors":[],"year":2026,"journal":"BP","url":"https://example.org/paper/"}',null) as duplicate_url \gset
select pg_temp.submit(6,'new','{"title":" CATALOG   TEST PAPER ","authors":[],"year":2000,"journal":"jeab","url":"https://example.org/another"}',null) as duplicate_citation \gset
select pg_temp.submit(6,'new','{"title":"Excluded duplicate","authors":[],"year":2026,"journal":"BP","url":"https://example.org/hidden"}',null) as duplicate_hidden \gset
select pg_temp.login(10);
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'duplicate_doi'),'23505','new DOI duplicate rejected on acceptance');
select pg_temp.assert((select q->'base_data'='null' and q->'current_version'='null'
  from jsonb_array_elements(public.moderation_queue()) q where q->>'id'=:'duplicate_doi'), 'new proposal moderation context has null base/current version');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'duplicate_url'),'23505','new URL duplicate rejected on acceptance');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'duplicate_citation'),'23505','new normalized citation duplicate rejected');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'duplicate_hidden'),'23505','new duplicate of excluded article rejected');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''reject'',''123456789'')',:'duplicate_doi'),'22023','moderator note requires 10 characters');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''reject'',null)',:'duplicate_doi'),'22023','moderator note cannot be null');
select pg_temp.expect_error(format('select public.decide_proposal(%L,''reject'',repeat(''x'',4001))',:'duplicate_doi'),'22023','moderator note limited to 4000 characters');
select pg_temp.assert(public.decide_proposal(:'duplicate_doi','reject','1234567890')->>'status'='rejected','10-character moderator note accepted');

-- Fault injection verifies the accepted-review uniqueness constraint independently
-- of the proposal constraint. Only the trusted test owner can construct this state.
select pg_temp.submit(2,'review','{}','agree',2) as guarded_review \gset
reset role;
insert into catalog_private.reviews(article_id,version,user_id,proposal_id,evidence,outcome)
  values ('20000000-0000-0000-0000-000000000001',2,'10000000-0000-0000-0000-000000000002',:'edit1',pg_temp.evidence(),'agree');
set local role authenticated;
select pg_temp.login(10);
select pg_temp.expect_error(format('select public.decide_proposal(%L,''accept'',''Checked full text.'')',:'guarded_review'),'23505','acceptance independently rejects a duplicate accepted reviewer');
reset role;
select pg_temp.assert((select status='pending' from catalog_private.proposals where id=:'guarded_review'),'duplicate acceptance rolls back decision atomically');

set local role authenticated;
select pg_temp.submit(11,'review','{}','insufficient',2,900) as rejected_review \gset
select pg_temp.login(10);
select public.decide_proposal(:'rejected_review','reject','Evidence needs a clearer location.');
select pg_temp.assert(pg_temp.submit(11,'review','{}','insufficient',2,900)=:'rejected_review'::uuid,'identical rejected review request returns original receipt');
select pg_temp.expect_error($q$select pg_temp.submit(11,'review','{}','insufficient',2,901)$q$,'23505','new request cannot repeat rejected article/version review');
reset role;
select pg_temp.assert((select count(*)=1 from catalog_private.proposals where user_id='10000000-0000-0000-0000-000000000001' and request_id='30000000-0000-0000-0000-000000000001'), 'post-version-change replay created no extra proposal');
select pg_temp.assert((select count(*)=1 from catalog_private.proposals where user_id='10000000-0000-0000-0000-000000000011' and base_version=2 and kind='review'), 'rejected-request replays created no extra proposal');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'revisions'->1->>'display_name'='Public contributor'
  and not (public.catalog_article('20000000-0000-0000-0000-000000000001')->'revisions'->0 ? 'display_name'), 'revision name is opted-in authenticated credit only');
select pg_temp.assert(public.catalog_article('20000000-0000-0000-0000-000000000001')->'corrections'=
  jsonb_build_array(jsonb_build_object('version',2,'changed_fields',jsonb_build_array('pages'),
    'created_at',public.catalog_article('20000000-0000-0000-0000-000000000001')->'revisions'->1->'created_at',
    'display_name','Public contributor')), 'article corrections expose accepted per-article credit without account ID');
set local role authenticated;
select pg_temp.login(6);
select public.update_catalog_profile('Public contributor',false);
select pg_temp.assert(not (public.catalog_article('20000000-0000-0000-0000-000000000001')->'corrections'->0 ? 'display_name')
  and not (public.catalog_article('20000000-0000-0000-0000-000000000001')->'revisions'->1 ? 'display_name'), 'opting out removes revision and correction names retroactively');
reset role;

-- Direct RPC quotas: old pending fixtures exercise the pending cap independently
-- of the rolling-hour cap without weakening any production immutability guard.
insert into auth.users(id) select ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid from generate_series(13,15) n;
insert into catalog_private.proposals(user_id,request_id,kind,patch,evidence,created_at)
  select '10000000-0000-0000-0000-000000000015',gen_random_uuid(),'new',
    jsonb_build_object('title','Old pending quota fixture '||n,'authors','[]'::jsonb,'year',2026,'journal','BP','url','https://example.org/pending/'||n),
    pg_temp.evidence(),clock_timestamp()-interval '2 hours' from generate_series(1,99) n;
set local role authenticated;
select pg_temp.submit(13,'new','{"title":"Hourly quota 1","authors":[],"year":2026,"journal":"BP","url":"https://example.org/hour/1"}',null,1,1001) as hourly_first \gset
do $$ declare n integer; begin
  for n in 2..30 loop
    perform pg_temp.submit(13,'new',jsonb_build_object('title','Hourly quota '||n,'authors','[]'::jsonb,'year',2026,'journal','BP','url','https://example.org/hour/'||n),null,1,1000+n);
  end loop;
end $$;
select pg_temp.assert(jsonb_array_length(public.my_proposals())=30,'direct RPC admits first 30 hourly proposals');
select pg_temp.expect_error($q$select pg_temp.submit(13,'new','{"title":"Hourly quota 31","authors":[],"year":2026,"journal":"BP","url":"https://example.org/hour/31"}',null,1,1031)$q$,'P0429','direct RPC denies 31st new proposal in rolling hour');
select pg_temp.login(10);
select public.decide_proposal(:'hourly_first','accept','Checked quota fixture citation.');
select pg_temp.assert(pg_temp.submit(13,'new','{"title":"Hourly quota 1","authors":[],"year":2026,"journal":"BP","url":"https://example.org/hour/1"}',null,1,1001)=:'hourly_first'::uuid,'accepted-request retry bypasses full hourly quota');
select pg_temp.assert((select q->>'status'='accepted' from jsonb_array_elements(public.my_proposals()) q where q->>'id'=:'hourly_first')
  and jsonb_array_length(public.my_proposals())=30,'accepted retry retains receipt and consumes no quota');
select pg_temp.expect_error($q$select pg_temp.submit(13,'new','{"title":"Hourly quota 31","authors":[],"year":2026,"journal":"BP","url":"https://example.org/hour/31"}',null,1,1031)$q$,'P0429','accepted proposal still counts toward rolling-hour quota');
select pg_temp.expect_error($q$select pg_temp.submit(13,'new','{"title":"Changed retry","authors":[],"year":2026,"journal":"BP","url":"https://example.org/hour/1"}',null,1,1001)$q$,'22023','conflicting idempotency key fails before quota check');
select pg_temp.assert(pg_temp.submit(14,'new','{"title":"Other user quota","authors":[],"year":2026,"journal":"BP","url":"https://example.org/other-user"}',null) is not null,'proposal quotas are scoped to authenticated user');

select pg_temp.submit(15,'new','{"title":"Pending quota 100","authors":[],"year":2026,"journal":"BP","url":"https://example.org/pending/100"}',null,1,2000) as pending_hundredth \gset
select pg_temp.assert(jsonb_array_length(public.my_proposals())=100,'99 old proposals do not consume hourly quota; 100th pending admitted');
select pg_temp.expect_error($q$select pg_temp.submit(15,'new','{"title":"Pending quota 101","authors":[],"year":2026,"journal":"BP","url":"https://example.org/pending/101"}',null,1,2001)$q$,'P0429','direct RPC denies 101st pending proposal');
select pg_temp.assert(pg_temp.submit(15,'new','{"title":"Pending quota 100","authors":[],"year":2026,"journal":"BP","url":"https://example.org/pending/100"}',null,1,2000)=:'pending_hundredth'::uuid
  and jsonb_array_length(public.my_proposals())=100,'idempotent retry at pending cap creates no proposal');
select pg_temp.login(10);
select public.decide_proposal(:'pending_hundredth','reject','Quota fixture review completed.');
select pg_temp.assert(pg_temp.submit(15,'new','{"title":"Pending quota 100","authors":[],"year":2026,"journal":"BP","url":"https://example.org/pending/100"}',null,1,2000)=:'pending_hundredth'::uuid,'rejected request replay does not consume quota');
select pg_temp.assert(pg_temp.submit(15,'new','{"title":"Pending quota 101","authors":[],"year":2026,"journal":"BP","url":"https://example.org/pending/101"}',null,1,2001) is not null,'deciding a proposal releases pending capacity');
reset role;
select pg_temp.assert((select count(*)=100 from catalog_private.proposals where user_id='10000000-0000-0000-0000-000000000015' and status='pending'), 'pending count never exceeds pilot cap');

select pg_temp.assert(public.catalog_index() = (select coalesce(jsonb_agg(catalog_private.public_article(a,true)
  order by a.created_at,a.id),'[]'::jsonb) from catalog_private.articles a where not a.excluded),
  'set-based index equals canonical projection after reviews, edits and moderation');

-- Even accidental table SELECT grants cannot expose rows under RLS.
grant usage on schema catalog_private to authenticated;
grant select on all tables in schema catalog_private to authenticated;
set local role authenticated;
select pg_temp.assert((select count(*)=0 from catalog_private.profiles),'RLS denies profile rows after accidental read grant');
select pg_temp.assert((select count(*)=0 from catalog_private.proposals),'RLS denies proposal rows after accidental read grant');
select pg_temp.assert((select count(*)=0 from catalog_private.articles),'RLS denies article rows after accidental read grant');
reset role;
rollback;
\echo 'All SQL regression assertions passed; fixtures rolled back.'
