-- pg_cron mints a one-use capability for each actual invocation. A scheduler
-- command holds neither a service key nor a reusable HTTP secret.
create table fieldwork_google.worker_tickets (
  digest bytea primary key, expires_at timestamptz not null
);
alter table fieldwork_google.worker_tickets enable row level security;
revoke all on fieldwork_google.worker_tickets from public,anon,authenticated,service_role;
create function fieldwork_google.issue_calendar_tick() returns text language plpgsql security definer set search_path='' as $$
declare ticket text:=replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
begin
  delete from fieldwork_google.worker_tickets where expires_at<=clock_timestamp();
  insert into fieldwork_google.worker_tickets values(sha256(convert_to(ticket,'UTF8')),clock_timestamp()+interval '90 seconds');
  return ticket;
end $$;
revoke all on function fieldwork_google.issue_calendar_tick() from public,anon,authenticated,service_role;
create function public.claim_calendar_tick(ticket text) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if length(ticket)<>64 or ticket !~ '^[0-9a-f]+$' then return false; end if;
  delete from fieldwork_google.worker_tickets where digest=sha256(convert_to(ticket,'UTF8')) and expires_at>clock_timestamp();
  return found;
end $$;
revoke all on function public.claim_calendar_tick(text) from public,anon,authenticated;
grant execute on function public.claim_calendar_tick(text) to service_role;
