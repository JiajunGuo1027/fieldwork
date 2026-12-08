-- Only a Google calendar returned by this application's create call can be bound.
-- The receipt outlives OAuth disconnect and is absent from workspace backups.
create table fieldwork_google.sync_targets (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  receipt uuid not null unique default gen_random_uuid(),
  account_hash bytea not null,
  calendar_id text unique check (calendar_id <> '' and lower(calendar_id) <> 'primary'),
  calendar_name text not null default 'Fieldwork QA 4B',
  enabled boolean not null default false,
  cursor_token text,
  last_success timestamptz,
  error_code text,
  lease uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now()
);
alter table fieldwork_google.sync_targets enable row level security;
revoke all on fieldwork_google.sync_targets from public, anon, authenticated, service_role;

create function fieldwork_google.pause_on_disconnect() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update fieldwork_google.sync_targets set enabled=false, lease=null, lease_until=null
    where owner_id=old.owner_id;
  return old;
end $$;
revoke all on function fieldwork_google.pause_on_disconnect() from public,anon,authenticated,service_role;
create trigger pause_dedicated_sync before delete on fieldwork_google.connections
  for each row execute function fieldwork_google.pause_on_disconnect();

create function public.google_sync_target(expected_owner uuid, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  c fieldwork_google.connections;
  t fieldwork_google.sync_targets;
  account_key bytea;
  requested_id text;
begin
  if expected_owner is null then raise exception 'Missing owner'; end if;
  perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,41));
  select * into c from fieldwork_google.connections where owner_id=expected_owner;
  if c.owner_id is null or not (c.scopes ? 'https://www.googleapis.com/auth/calendar.app.created') then
    raise exception 'Dedicated consent required'; end if;
  account_key := sha256(convert_to(lower(c.account),'UTF8'));
  select * into t from fieldwork_google.sync_targets where owner_id=expected_owner;
  if t.owner_id is not null and t.account_hash <> account_key then
    if operation='status' then return '{"accountMismatch":true}'::jsonb; end if;
    raise exception 'Original Google account required';
  end if;
  if operation='status' then
    if t.owner_id is null then return null; end if;
    return jsonb_build_object('calendarId',t.calendar_id,'name',t.calendar_name,'enabled',t.enabled,
      'provisioning',t.calendar_id is null,'lastSuccess',t.last_success,'error',t.error_code);
  end if;
  if c.generation is distinct from (payload->>'generation')::uuid then raise exception 'Connection changed'; end if;
  if operation='reserve' then
    if t.owner_id is not null then return jsonb_build_object('reserved',false,'provisioned',t.calendar_id is not null,'receipt',t.receipt); end if;
    insert into fieldwork_google.sync_targets(owner_id,account_hash) values(expected_owner,account_key) returning * into t;
    return jsonb_build_object('reserved',true,'receipt',t.receipt);
  end if;
  if t.owner_id is null then raise exception 'Target required'; end if;
  if operation='bind' then
    requested_id:=payload->>'calendarId';
    if t.receipt is distinct from (payload->>'receipt')::uuid or t.calendar_id is not null
      or requested_id is null or lower(requested_id) in ('primary',lower(c.account))
      or requested_id !~ '^[A-Za-z0-9._+-]+@group\.calendar\.google\.com$'
      then raise exception 'Invalid target receipt'; end if;
    update fieldwork_google.sync_targets set calendar_id=requested_id,enabled=true where owner_id=expected_owner;
    return 'true';
  end if;
  if t.calendar_id is null then raise exception 'Creation awaiting confirmation'; end if;
  if operation='enable' or operation='pause' then
    update fieldwork_google.sync_targets set enabled=operation='enable',lease=null,lease_until=null
      where owner_id=expected_owner;
    return 'true';
  end if;
  if not t.enabled then raise exception 'Sync is paused'; end if;
  if operation='begin' then
    if t.lease is not null and t.lease_until>clock_timestamp() then return null; end if;
    update fieldwork_google.sync_targets set lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '75 seconds'
      where owner_id=expected_owner returning * into t;
    return jsonb_build_object('lease',t.lease,'calendarId',t.calendar_id,'receipt',t.receipt,'cursor',t.cursor_token);
  end if;
  if t.lease is null or t.lease is distinct from (payload->>'lease')::uuid or t.lease_until<=clock_timestamp()
    then raise exception 'Sync lease expired'; end if;
  if operation='guard' then
    update fieldwork_google.sync_targets set lease_until=clock_timestamp()+interval '75 seconds' where owner_id=expected_owner;
    return to_jsonb(t.calendar_id);
  elsif operation='finish' then
    update fieldwork_google.sync_targets set cursor_token=coalesce(payload->>'cursor',cursor_token),
      last_success=case when payload->>'error' is null then now() else last_success end,
      error_code=payload->>'error',lease=null,lease_until=null where owner_id=expected_owner;
    return 'true';
  end if;
  raise exception 'Unknown target operation';
end $$;
revoke all on function public.google_sync_target(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.google_sync_target(uuid,text,jsonb) to service_role;
