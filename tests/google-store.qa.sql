-- Use db query --remote=mfpaslmieuhdradwvynv --file tests/google-store.qa.sql --yes.
-- All synthetic rows are rolled back. Refuse to displace a real or in-flight connection.
begin;
do $$
declare
  a uuid := (select id from auth.users where email = 'fieldwork-qa-a@example.test');
  b uuid := (select id from auth.users where email = 'fieldwork-qa-b@example.test');
  attempt jsonb := jsonb_build_object('stateHash','qa-state','browserHash','qa-browser','verifierCipher','qa-only',
    'expiresAt',now() + interval '2 minutes');
  grant_data jsonb := '{"stateHash":"qa-state","tokenCipher":"qa-only-encrypted-fixture","account":"QA synthetic","scopes":[]}';
  generation uuid;
  ticket uuid;
  reservation jsonb;
  snap jsonb;
  cache jsonb := '{"calendars":[{"id":"qa-calendar","name":"QA fixture"}],"events":[],"windowStart":"2026-12-04T00:00:00Z","windowEnd":"2026-12-05T00:00:00Z"}';
begin
  if a is null or b is null or a=b then raise exception 'Requires both dedicated QA accounts'; end if;
  if exists(select 1 from fieldwork_google.connections where owner_id in (a,b))
    or exists(select 1 from fieldwork_google.attempts where owner_id in (a,b)) then
    raise exception 'Requires unused dedicated QA connections'; end if;
  perform public.google_calendar_store(a, 'begin', attempt);
  if public.google_calendar_store(a, 'stage', attempt || '{"codeCipher":"qa-only-code"}'::jsonb) is distinct from 'true'::jsonb
    or public.google_calendar_store(b, 'claimStaged', attempt) is not null
    or public.google_calendar_store(a, 'consume', attempt) is not null
    or (public.google_calendar_store(a, 'claimStaged', attempt)->>'codeCipher') is distinct from 'qa-only-code'
    or public.google_calendar_store(a, 'claimStaged', attempt) is not null
    or public.google_calendar_store(a, 'connect', grant_data) is distinct from 'true'::jsonb then
    raise exception 'OAuth claim or ownership regression'; end if;
  generation := (public.google_calendar_store(a, 'session', '{}')->>'generation')::uuid;
  ticket := (public.google_calendar_store(a,'startSync',jsonb_build_object('generation',generation))->>'ticket')::uuid;
  perform public.google_calendar_store(a,'finishSync',cache || jsonb_build_object('ticket',ticket,'generation',generation));
  perform public.google_calendar_store(a,'select','{"calendars":[{"id":"qa-calendar","visible":true,"busy":true}]}');
  ticket := (public.google_calendar_store(a,'startSync',jsonb_build_object('generation',generation))->>'ticket')::uuid;
  perform public.google_calendar_store(a,'finishSync',cache || jsonb_build_object('ticket',ticket,'generation',generation,
    'events','[{"id":"qa-event","calendarId":"qa-calendar","title":"QA external sample"}]'::jsonb));
  snap := public.google_calendar_store(a,'status','{}');
  if jsonb_array_length(snap->'events') <> 1 or snap ? 'tokenCipher' or snap->>'lastSync' is null
    or public.google_calendar_store(b,'session','{}') is not null
    or jsonb_array_length(public.google_calendar_store(b,'status','{}')->'events') <> 0 then
    raise exception 'Cache ownership regression'; end if;
  perform public.google_calendar_store(b,'begin',attempt);
  perform public.google_calendar_store(b,'consume',attempt);
  if public.google_calendar_store(b,'connect',grant_data) is distinct from 'false'::jsonb then
    raise exception 'Primary Google account already in use'; end if;
  reservation := public.google_calendar_store(a,'disconnect','{}');
  if public.google_calendar_store(b,'connect',grant_data) is distinct from 'false'::jsonb then
    raise exception 'Revocation reservation not enforced'; end if;
  perform public.google_calendar_store(a,'finishDisconnect',jsonb_build_object('claim', reservation->>'claim'));
  if public.google_calendar_store(b,'connect',grant_data) is distinct from 'true'::jsonb then
    raise exception 'Released Google grant cannot reconnect'; end if;
  if public.google_calendar_store(a,'finishSync',cache || jsonb_build_object('ticket',ticket,'generation',generation))
    is distinct from 'false'::jsonb then raise exception 'Stale refresh resurrected connection'; end if;
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='fieldwork_google' and c.relkind='r' and c.relrowsecurity) <> 5 then
    raise exception 'RLS missing'; end if;
  if has_function_privilege('anon','public.google_calendar_store(uuid,text,jsonb)','execute')
    or has_function_privilege('authenticated','public.google_calendar_store(uuid,text,jsonb)','execute')
    or not has_function_privilege('service_role','public.google_calendar_store(uuid,text,jsonb)','execute') then
    raise exception 'Unexpected RPC privileges'; end if;
end $$;
rollback;
