-- One-time, production-only installation. The deployment must explicitly target
-- fieldwork-prod. Never include this file in db push or a portable restore.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$
begin
  if to_regprocedure('fieldwork_google.dispatch_qa_tick()') is not null
     or exists (select from cron.job where jobname like 'fieldwork-calendar-%')
     or not exists (select from supabase_migrations.schema_migrations where version='20261213000100') then
    raise exception 'Check project, existing schedule and first-sync review migration';
  end if;
end $$;
create function fieldwork_google.dispatch_prod_tick() returns void
language plpgsql security definer set search_path='' as $$
begin
  if not exists (select from public.google_due_calendar_jobs()) then return; end if;
  perform net.http_post(
    url:='https://mwqbkkzzgxjoddhlfzhc.supabase.co/functions/v1/calendar-worker',
    headers:=jsonb_build_object(
      'Authorization','Bearer '||fieldwork_google.issue_calendar_tick(),
      'Content-Type','application/json'
    ),
    body:='{}'::jsonb,timeout_milliseconds:=90000
  );
end $$;
revoke all on function fieldwork_google.dispatch_prod_tick() from public,anon,authenticated,service_role;
select cron.schedule('fieldwork-calendar-prod','*/15 * * * *','select fieldwork_google.dispatch_prod_tick()');
commit;
