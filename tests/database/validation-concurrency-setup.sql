\set ON_ERROR_STOP on
-- Synthetic records inside the disposable Unix-socket-only regression database.
insert into auth.users(id,email) values
 ('10000000-0000-0000-0000-000000000086','claims@test.invalid'),
 ('10000000-0000-0000-0000-000000000087','baseline-first@test.invalid'),
 ('10000000-0000-0000-0000-000000000088','exposure-first@test.invalid');
insert into catalog_private.validation_pool(binding_key,enabled)
 select binding_key,true from catalog_private.coding_items where current on conflict(binding_key) do update set enabled=true;
insert into catalog_private.coding_tasks(binding_key,user_id)
 select binding_key,u::uuid from catalog_private.coding_items cross join unnest(array['10000000-0000-0000-0000-000000000087','10000000-0000-0000-0000-000000000088'])u where current;
select catalog_private.validation_science(a.review_bytes::jsonb)||jsonb_build_object(
 'inspected_coverage','Human examined Methods in this synthetic concurrency fixture.',
 'source_alignment','external_source','prior_exposure',jsonb_build_object('canonical',false,'ai',true),
 'evidence',jsonb_build_object('basis','full_text','locator','Methods','source_url','https://example.org/paper','rationale','The human personally examined the external source in this synthetic fixture.'),
 'ai_feedback',(select jsonb_agg(jsonb_build_object('pass',r.pass,'review_hash',r.review_hash,'outcome','agree','rationale','Human inspection supports the operations described in this AI assessment.') order by r.pass) from catalog_private.coding_ai r where r.binding_key=a.binding_key)) as human
 from catalog_private.coding_ai a join catalog_private.coding_items i on i.binding_key=a.binding_key where i.current and a.pass='A' limit 1;
