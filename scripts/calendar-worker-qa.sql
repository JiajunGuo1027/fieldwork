-- Explicit opt-in after the QA Edge Function and its server secrets are ready.
-- Run only via the QA provisioning command documented in PHASE_4C.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create or replace function fieldwork_google.dispatch_qa_tick() returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.google_due_calendar_jobs()) then return; end if;
  perform net.http_post(url:='https://mfpaslmieuhdradwvynv.supabase.co/functions/v1/calendar-worker',
    headers:=jsonb_build_object('Authorization','Bearer '||fieldwork_google.issue_calendar_tick(),'Content-Type','application/json'),
    body:='{}'::jsonb,timeout_milliseconds:=90000);
end $$;
revoke all on function fieldwork_google.dispatch_qa_tick() from public,anon,authenticated,service_role;
select cron.schedule('fieldwork-calendar-qa','*/15 * * * *','select fieldwork_google.dispatch_qa_tick()');
