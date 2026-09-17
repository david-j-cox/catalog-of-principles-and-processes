\set ON_ERROR_STOP on

-- A self-managed database without the optional platform helper must still work.
\ir ../../supabase/migrations/20260912224802_restrict_rls_helper.sql

create function public.rls_auto_enable() returns event_trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare command record;
begin
  for command in select * from pg_event_trigger_ddl_commands() loop
    if command.schema_name = 'public' and command.object_type = 'table' then
      execute format('alter table %s enable row level security', command.object_identity);
    end if;
  end loop;
end;
$$;
create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE')
  execute function public.rls_auto_enable();
grant execute on function public.rls_auto_enable() to public, anon, authenticated;

\ir ../../supabase/migrations/20260912224802_restrict_rls_helper.sql
\ir ../../supabase/migrations/20260912224802_restrict_rls_helper.sql

begin;
create table public.rls_helper_test (id integer);
do $$
begin
  if has_function_privilege('anon','public.rls_auto_enable()','EXECUTE')
     or has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE') then
    raise exception 'Helper remains executable by browser roles';
  end if;
  raise notice 'PASS: optional helper denies anonymous and signed-in execution';
  if not (select relrowsecurity from pg_class where oid='public.rls_helper_test'::regclass)
     or not exists(select 1 from pg_event_trigger where evtname='ensure_rls' and evtenabled='O') then
    raise exception 'Automatic RLS no longer works';
  end if;
  raise notice 'PASS: automatic RLS still protects new tables';
  if not has_function_privilege('anon','public.catalog_index()','EXECUTE')
     or has_function_privilege('anon','public.catalog_session_profile()','EXECUTE')
     or not has_function_privilege('authenticated','public.catalog_session_profile()','EXECUTE') then
    raise exception 'Catalog RPC grants changed';
  end if;
  raise notice 'PASS: catalog RPC permissions are unchanged';
end;
$$;
rollback;
drop event trigger ensure_rls;
drop function public.rls_auto_enable();
