#!/usr/bin/env bash
set -euo pipefail
CODING_RACE_ROOT=$(cd "$(dirname "$0")" && pwd)
CODING_RACE_PSQL="${PG_BINDIR:-$(pg_config --bindir)}/psql"
CODING_RACE_LOG=$(mktemp -d /tmp/catalog-coding-races.XXXXXX)
sql(){ "$CODING_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 -c "$1"; }
"$CODING_RACE_PSQL" -Xq -v ON_ERROR_STOP=1 -f "$CODING_RACE_ROOT/coding-concurrency.sql" >"$CODING_RACE_LOG/setup.log" 2>&1 || { cat "$CODING_RACE_LOG/setup.log"; exit 1; }
# The first transaction holds its application locks at an observed advisory gate.
race(){
 local label="$1" first="$2" second="$3" expected="$4" gate=739124 ready=false blocked=false status=0
 PGAPPNAME=coding-race-gate "$CODING_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 -c "select pg_advisory_lock($gate);select pg_sleep(30)" >"$CODING_RACE_LOG/$label.gate" 2>&1 &
 local gatepid=$!
 for _ in {1..100}; do if [[ $(sql "select exists(select 1 from pg_stat_activity where application_name='coding-race-gate' and wait_event='PgSleep')") == t ]]; then ready=true;break;fi;sleep 0.02;done
 [[ $ready == true ]] || { cat "$CODING_RACE_LOG/$label.gate";exit 1; }
 PGAPPNAME=coding-race-first "$CODING_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 -c "begin;$first;select pg_advisory_xact_lock($gate);commit;" >"$CODING_RACE_LOG/$label.first" 2>&1 &
 local firstpid=$!;ready=false
 for _ in {1..100}; do if [[ $(sql "select exists(select 1 from pg_stat_activity where application_name='coding-race-first' and wait_event='advisory')") == t ]]; then ready=true;break;fi;sleep 0.02;done
 if [[ $ready != true ]]; then sql "select pg_terminate_backend(pid) from pg_stat_activity where application_name='coding-race-gate'" >/dev/null;wait "$gatepid" || true;wait "$firstpid" || true;cat "$CODING_RACE_LOG/$label.first";exit 1;fi
 PGAPPNAME=coding-race-second "$CODING_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "begin;$second;commit;" >"$CODING_RACE_LOG/$label.second" 2>&1 &
 local secondpid=$!
 for _ in {1..100};do if [[ $(sql "select exists(select 1 from pg_stat_activity where application_name='coding-race-second' and wait_event_type='Lock')") == t ]];then blocked=true;break;fi;sleep 0.02;done
 sql "select pg_terminate_backend(pid) from pg_stat_activity where application_name='coding-race-gate'" >/dev/null
 wait "$gatepid" || true
 wait "$firstpid" || { cat "$CODING_RACE_LOG/$label.first";exit 1; }
 wait "$secondpid" || status=$?
 [[ $blocked == true ]] || { cat "$CODING_RACE_LOG/$label.second";printf 'FAIL no actual lock wait: %s\n' "$label";exit 1; }
 if [[ $expected == success ]];then [[ $status == 0 ]] || { cat "$CODING_RACE_LOG/$label.second";exit 1; }
 else [[ $status != 0 ]] && rg -q "ERROR:  $expected:" "$CODING_RACE_LOG/$label.second" || { cat "$CODING_RACE_LOG/$label.second";exit 1; };fi
 printf 'PASS concurrent coding %s (%s)\n' "$label" "$expected"
}
race identical-baseline 'set local role authenticated;select coding_test.save(81,81)' 'set local role authenticated;select coding_test.save(81,81)' success
race competing-baselines 'set local role authenticated;select coding_test.save(82,82)' 'set local role authenticated;select coding_test.save(82,83)' 23505
race repeated-reveal 'set local role authenticated;select coding_test.reveal(81)' 'set local role authenticated;select coding_test.reveal(81)' success
race identical-assisted 'set local role authenticated;select coding_test.save(81,84,true)' 'set local role authenticated;select coding_test.save(81,84,true)' success
CODING_CHANGED_HEX=$(python3 -c 'import pathlib,sys;print(pathlib.Path(sys.argv[1]).read_bytes().hex())' "$CODING_CHANGED_MANIFEST")
race source-update-vs-baseline "select catalog_private.import_coding(convert_from(decode('$CODING_CHANGED_HEX','hex'),'UTF8'))" 'set local role authenticated;select coding_test.save(84,85)' 40001
sql "do \$\$begin if (select count(*) from catalog_private.coding_human)<>3 or (select count(*) from catalog_private.coding_items)<>2 or (select count(*) from catalog_private.coding_tasks where revealed_at is not null)<>1 or (select count(*) from catalog_private.reviews)<>0 or (select count(*) from catalog_private.proposals)<>0 then raise exception 'Concurrent history/canonical counts differ';end if;end\$\$;"
printf 'PASS source supersession preserves old baselines/exposure and opens fresh task\n'
sql "begin;set local role authenticated;select coding_test.login(81);do \$\$declare page jsonb:=public.coding_tasks();oldtask jsonb;newtask jsonb;begin oldtask:=public.coding_task((page->'tasks'->0->>'id')::uuid);newtask:=public.coding_task((page->'tasks'->1->>'id')::uuid);if oldtask->>'stale'<>'true' or jsonb_array_length(oldtask->'human_assessments')<>2 or newtask->>'baseline_saved'<>'false' or newtask->>'revealed_at' is not null then raise exception 'Historical/fresh task state incorrect';end if;begin perform public.reveal_coding_ai((oldtask->>'id')::uuid,oldtask->>'binding_key',1);raise exception 'Stale reveal unexpectedly allowed';exception when serialization_failure then null;end;end\$\$;rollback;"
printf 'PASS stale assigned history readable, fresh task blank, stale reveal blocked\n'
sql "begin;set local role authenticated;select coding_test.login(81);do \$\$declare page jsonb:=public.coding_tasks();oldtask jsonb;h jsonb;result jsonb;begin oldtask:=public.coding_task((page->'tasks'->0->>'id')::uuid);for h in select value from jsonb_array_elements(oldtask->'human_assessments') loop if h->>'phase'='baseline' then result:=public.save_coding_baseline((oldtask->>'id')::uuid,oldtask->>'binding_key',1,h->'assessment',(h->>'request_id')::uuid);else result:=public.save_coding_assisted((oldtask->>'id')::uuid,oldtask->>'binding_key',1,h->'assessment',(h->>'request_id')::uuid);end if;if result->>'id'<>h->>'id' then raise exception 'Saved receipt changed after supersession';end if;begin perform public.save_coding_baseline((oldtask->>'id')::uuid,oldtask->>'binding_key',1,(h->'assessment')||'{\"gaps\":[\"Conflicting replay\"]}'::jsonb,(h->>'request_id')::uuid);raise exception 'Conflicting replay accepted';exception when invalid_parameter_value then null;end;end loop;end\$\$;rollback;"
printf 'PASS own exact baseline/assisted replay after supersession returns original receipts; changed payload denied\n'
