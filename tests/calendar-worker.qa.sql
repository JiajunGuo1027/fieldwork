-- Real Postgres, synthetic unused regression identities, all changes rolled back.
begin;
do $$
declare
  a uuid; b uuid; cap text; s jsonb; claim jsonb; prepare jsonb; label text:='synthetic-worker@example.test';
begin
  select id into strict a from auth.users where email='fieldwork-qa-regression-a@example.test';
  select id into strict b from auth.users where email='fieldwork-qa-regression-b@example.test';
  if exists(select from fieldwork_google.connections where owner_id in(a,b)) or exists(select from fieldwork_google.attempts where owner_id in(a,b)) then
    raise exception 'Requires unused synthetic owners'; end if;
  insert into fieldwork_google.connections(owner_id,token_cipher,account,scopes) values(a,'synthetic',label,'[]');
  cap:=fieldwork_google.issue_calendar_tick();
  if not public.claim_calendar_tick(cap) or public.claim_calendar_tick(cap) then raise exception 'Ticket replay'; end if;
  perform public.google_calendar_job(a,'configure','{"enabled":true}');
  claim:=public.google_calendar_job(a,'claim','{"trigger":"cron"}');
  if claim->>'lease' is null or public.google_calendar_job(a,'claim','{"trigger":"manual"}') is not null or
    public.google_calendar_job(b,'status','{}') is not null then raise exception 'Claim isolation'; end if;
  perform public.google_calendar_job(a,'finish',claim);
  claim:=public.google_calendar_job(a,'claim','{"trigger":"manual"}');
  perform public.google_calendar_job(a,'finish',claim);
  if not exists (select from fieldwork_google.calendar_jobs where owner_id=a and due_at=
    date_bin(interval '15 minutes',last_success,timestamptz '2000-01-01 00:00+00')+interval '15 minutes') then
    raise exception 'Interactive activity postponed the next cron tick'; end if;
  claim:=public.google_calendar_job(a,'claim','{"trigger":"manual"}');
  perform public.google_calendar_job(a,'finish',claim||'{"error":"rate_limited","retryAfter":180}'::jsonb);
  s:=public.google_calendar_job(a,'status','{}');
  if s->>'state'<>'retry' or (s->>'retryAt')::timestamptz < now()+interval '175 seconds' then raise exception 'Incorrect backoff'; end if;
  claim:=public.google_calendar_job(a,'claim','{"trigger":"manual"}');
  perform public.google_calendar_job(a,'finish',claim||'{"error":"reconnect_required"}'::jsonb);
  if public.google_calendar_job(a,'claim','{"trigger":"cron"}') is not null then raise exception 'Revoked grant still runs'; end if;
  prepare:=jsonb_build_object('stateHash','synthetic-state','browserHash','synthetic-browser','verifierCipher','synthetic','expiresAt',now()+interval '5 minutes');
  perform public.google_calendar_store(a,'begin',prepare);
  perform public.google_calendar_store(a,'stage',prepare||'{"codeCipher":"synthetic"}'::jsonb);
  perform public.google_calendar_store(a,'claimStaged',prepare);
  if public.google_calendar_store(a,'connect',prepare||jsonb_build_object('account','wrong-account','tokenCipher','synthetic','scopes','[]'::jsonb))<>'false' then raise exception 'Wrong renewal owner'; end if;
  if public.google_calendar_store(a,'connect',prepare||jsonb_build_object('account',label,'tokenCipher','replacement','scopes','[]'::jsonb))<>'true' then raise exception 'Renewal failed'; end if;
  if public.google_calendar_job(a,'status','{}')->>'state'<>'off' then raise exception 'Renewal needs explicit resume'; end if;
  perform public.google_calendar_store(a,'disconnect','{}');
  if public.google_calendar_job(a,'claim','{"trigger":"cron"}') is not null then raise exception 'Disconnected job still runs'; end if;
end $$;
rollback;
select 'pass' as qa_job_recovery_isolation_and_renewal;
