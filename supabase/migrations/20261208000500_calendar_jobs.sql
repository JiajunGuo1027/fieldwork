-- No scheduler is installed or enabled by a migration. Owners opt in separately.
create table fieldwork_google.calendar_jobs (
  owner_id uuid primary key references fieldwork_google.connections(owner_id) on delete cascade,
  enabled boolean not null default false,
  dirty bigint not null default 0, handled bigint not null default 0, claimed bigint not null default 0,
  lease uuid, lease_until timestamptz, due_at timestamptz not null default now(), retry_at timestamptz,
  failures integer not null default 0, error_code text, reconnect boolean not null default false,
  last_run timestamptz, last_success timestamptz, last_background timestamptz, last_background_success timestamptz,
  last_trigger text, last_inventory timestamptz
);
alter table fieldwork_google.calendar_jobs enable row level security;
revoke all on fieldwork_google.calendar_jobs from public,anon,authenticated,service_role;
create index calendar_jobs_due on fieldwork_google.calendar_jobs(due_at) where enabled and not reconnect;

create function fieldwork_google.queue_calendar_edit() returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid:=coalesce(new.owner_id,old.owner_id);
begin
  if current_setting('fieldwork.google_apply',true)='on' then return null; end if;
  if tg_table_name='scheduled_blocks' then
    if new.google_sync is not true and old.google_sync is not true then return null; end if;
  elsif not exists(select from public.scheduled_blocks where owner_id=uid and id=coalesce(new.block_id,old.block_id) and google_sync) then return null;
  end if;
  update fieldwork_google.calendar_jobs set dirty=dirty+1,due_at=least(due_at,clock_timestamp()) where owner_id=uid and enabled;
  return null;
end $$;
revoke all on function fieldwork_google.queue_calendar_edit() from public,anon,authenticated,service_role;
create trigger queue_calendar_edit after insert or update or delete on public.scheduled_blocks for each row execute function fieldwork_google.queue_calendar_edit();
create trigger queue_exception_edit after insert or update or delete on public.calendar_exceptions for each row execute function fieldwork_google.queue_calendar_edit();

create function fieldwork_google.pause_calendar_jobs() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update fieldwork_google.calendar_jobs set enabled=false,lease=null,lease_until=null,retry_at=null,reconnect=false,failures=0,error_code=null where owner_id=new.owner_id;
  return null;
end $$;
revoke all on function fieldwork_google.pause_calendar_jobs() from public,anon,authenticated,service_role;
create trigger pause_jobs_with_target after update of enabled on fieldwork_google.sync_targets for each row when (new.enabled=false) execute function fieldwork_google.pause_calendar_jobs();
create trigger pause_jobs_on_reconsent after update of generation on fieldwork_google.connections for each row when(new.generation is distinct from old.generation) execute function fieldwork_google.pause_calendar_jobs();

create function public.google_calendar_job(expected_owner uuid,operation text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j fieldwork_google.calendar_jobs; ts timestamptz:=clock_timestamp(); src text:=payload->>'trigger';
  e text:=payload->>'error'; is_auth boolean; generation uuid;
begin
  if expected_owner is null then raise exception 'Owner required'; end if;
  select c.generation into generation from fieldwork_google.connections c where c.owner_id=expected_owner for key share;
  if generation is null then return null; end if;
  insert into fieldwork_google.calendar_jobs(owner_id) values(expected_owner) on conflict do nothing;
  select * into strict j from fieldwork_google.calendar_jobs where owner_id=expected_owner for update;
  if operation='status' then
    return jsonb_build_object('enabled',j.enabled,'intervalMinutes',15,'state',case when j.reconnect then 'reconnect' when j.lease_until>ts then 'running' when j.failures>0 then 'retry' when not j.enabled then 'off' else 'ready' end,
      'pending',j.dirty>j.handled,'lastRun',j.last_run,'lastSuccess',j.last_success,'lastBackground',j.last_background,'lastBackgroundSuccess',j.last_background_success,'retryAt',j.retry_at,'error',j.error_code,'trigger',j.last_trigger);
  elsif operation='configure' then
    if jsonb_typeof(payload->'enabled') is distinct from 'boolean' then raise exception 'Invalid setting'; end if;
    update fieldwork_google.calendar_jobs set enabled=(payload->>'enabled')::boolean,due_at=ts where owner_id=expected_owner;
    return 'true';
  elsif operation='claim' then
    if src is null or src not in ('cron','edit','foreground','manual') then raise exception 'Invalid trigger'; end if;
    if j.lease_until>ts or j.reconnect or (src<>'manual' and (not j.enabled or j.retry_at>ts)) then return null; end if;
    if (src='cron' and j.due_at>ts) or (src='edit' and j.handled>=j.dirty) or
       (src='foreground' and j.last_run>ts-interval '60 seconds' and j.handled>=j.dirty) then return null; end if;
    update fieldwork_google.calendar_jobs set lease=gen_random_uuid(),lease_until=ts+interval '100 seconds',last_run=ts,last_trigger=src,claimed=dirty,
      last_background=case when src='cron' then ts else last_background end where owner_id=expected_owner returning * into j;
    return jsonb_build_object('lease',j.lease,'generation',generation,'audit',j.last_inventory is null or j.last_inventory<=ts-interval '1 hour' or src='manual');
  elsif operation='finish' then
    if j.lease is null or j.lease is distinct from (payload->>'lease')::uuid or generation is distinct from (payload->>'generation')::uuid then return 'false'; end if;
    if e is not null and e not in ('rate_limited','network','timeout','reconnect_required','sync_busy','event_errors','sync_failed','target_changed') then raise exception 'Invalid error code'; end if;
    is_auth:=coalesce(e='reconnect_required',false);
    update fieldwork_google.calendar_jobs set lease=null,lease_until=null,error_code=e,reconnect=is_auth,failures=case when e is null then 0 else least(failures+1,12) end,
      retry_at=case when e is not null and not is_auth then ts+make_interval(secs=> greatest(least(60*power(2,least(failures,6)),3600),least(coalesce((payload->>'retryAfter')::integer,0),86400))) end,
      due_at=case when dirty>claimed or e is not null then ts when last_trigger='cron' then date_bin(interval '15 minutes',ts,timestamptz '2000-01-01 00:00+00')+interval '15 minutes' else ts+interval '15 minutes' end,
      handled=case when e is null then claimed else handled end,last_success=case when e is null then ts else last_success end,
      last_inventory=case when e is null and (payload->>'audited')::boolean then ts else last_inventory end,
      last_background_success=case when e is null and last_trigger='cron' then ts else last_background_success end where owner_id=expected_owner;
    return 'true';
  end if;
  raise exception 'Unknown job operation';
end $$;
create function public.google_due_calendar_jobs() returns setof uuid language sql stable security definer set search_path='' as $$
  select owner_id from fieldwork_google.calendar_jobs where enabled and not reconnect and due_at<=now()
    and coalesce(retry_at,'-infinity')<=now() and coalesce(lease_until,'-infinity')<=now() order by due_at,owner_id limit 1
$$;
revoke all on function public.google_calendar_job(uuid,text,jsonb),public.google_due_calendar_jobs() from public,anon,authenticated;
grant execute on function public.google_calendar_job(uuid,text,jsonb),public.google_due_calendar_jobs() to service_role;
