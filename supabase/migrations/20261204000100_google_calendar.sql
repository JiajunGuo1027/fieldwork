-- Server-only OAuth material and a replaceable, read-only Google projection.
-- These tables are deliberately absent from workspace_snapshot and restore_workspace.
create schema fieldwork_google;
revoke all on schema fieldwork_google from public, anon, authenticated;

create table fieldwork_google.attempts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  state_hash text not null,
  browser_hash text not null,
  verifier_cipher text not null,
  expires_at timestamptz not null,
  claimed boolean not null default false
);
create table fieldwork_google.connections (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  generation uuid not null default gen_random_uuid(),
  token_cipher text not null,
  account text not null,
  scopes jsonb not null check (jsonb_typeof(scopes) = 'array'),
  refresh_ticket uuid,
  last_sync timestamptz,
  window_start timestamptz,
  window_end timestamptz,
  error_code text
);
create table fieldwork_google.calendars (
  owner_id uuid not null references fieldwork_google.connections(owner_id) on delete cascade,
  calendar_id text not null,
  details jsonb not null,
  visible boolean not null default false,
  busy boolean not null default false,
  primary key (owner_id, calendar_id)
);
create table fieldwork_google.events (
  owner_id uuid not null,
  calendar_id text not null,
  event_id text not null,
  details jsonb not null,
  primary key (owner_id, calendar_id, event_id),
  foreign key (owner_id, calendar_id) references fieldwork_google.calendars(owner_id, calendar_id) on delete cascade
);

alter table fieldwork_google.attempts enable row level security;
alter table fieldwork_google.connections enable row level security;
alter table fieldwork_google.calendars enable row level security;
alter table fieldwork_google.events enable row level security;
revoke all on all tables in schema fieldwork_google from public, anon, authenticated;

create function public.google_calendar_store(expected_owner uuid, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  conn fieldwork_google.connections;
  secret text;
  calendars jsonb;
  events jsonb;
  ticket uuid;
  choice jsonb;
begin
  if expected_owner is null then raise exception 'Missing owner'; end if;
  -- Serialize only the short database transactions; provider calls run outside them.
  perform pg_advisory_xact_lock(hashtextextended(expected_owner::text, 41));
  select * into conn from fieldwork_google.connections where owner_id = expected_owner;

  case operation
    when 'begin' then
      insert into fieldwork_google.attempts (owner_id, state_hash, browser_hash, verifier_cipher, expires_at)
      values (expected_owner, payload->>'stateHash', payload->>'browserHash', payload->>'verifierCipher',
              least((payload->>'expiresAt')::timestamptz, now() + interval '10 minutes'))
      on conflict (owner_id) do update set state_hash = excluded.state_hash, browser_hash = excluded.browser_hash,
        verifier_cipher = excluded.verifier_cipher, expires_at = excluded.expires_at, claimed = false;
    when 'consume' then
      update fieldwork_google.attempts set claimed = true
      where owner_id = expected_owner and state_hash = payload->>'stateHash' and browser_hash = payload->>'browserHash'
        and expires_at > now() and not claimed returning verifier_cipher into secret;
      return to_jsonb(secret);
    when 'connect' then
      delete from fieldwork_google.attempts where owner_id = expected_owner and state_hash = payload->>'stateHash'
        and claimed and expires_at > now();
      if not found then return 'false'::jsonb; end if;
      -- A different Google account must never inherit the old account's selections or cache.
      delete from fieldwork_google.connections where owner_id = expected_owner;
      insert into fieldwork_google.connections (owner_id, token_cipher, account, scopes)
        values (expected_owner, payload->>'tokenCipher', payload->>'account', payload->'scopes');
      return 'true'::jsonb;
    when 'disconnect' then
      delete from fieldwork_google.attempts where owner_id = expected_owner;
      delete from fieldwork_google.connections where owner_id = expected_owner returning token_cipher into secret;
      return to_jsonb(secret);
    when 'session' then
      if conn.owner_id is null then return null; end if;
      return jsonb_build_object('generation', conn.generation, 'tokenCipher', conn.token_cipher);
    when 'rotate' then
      update fieldwork_google.connections set token_cipher = payload->>'newCipher'
        where owner_id = expected_owner and generation = (payload->>'generation')::uuid
          and token_cipher = payload->>'oldCipher';
      return to_jsonb(found);
    when 'status' then
      select coalesce(jsonb_agg(c.details || jsonb_build_object('visible', c.visible, 'busy', c.busy)
        order by c.details->>'name', c.calendar_id), '[]') into calendars
        from fieldwork_google.calendars c where c.owner_id = expected_owner;
      select coalesce(jsonb_agg(e.details order by e.details->>'start', e.calendar_id, e.event_id), '[]') into events
        from fieldwork_google.events e join fieldwork_google.calendars c using(owner_id, calendar_id)
        where e.owner_id = expected_owner and (c.visible or c.busy);
      return jsonb_build_object('connected', conn.owner_id is not null, 'account', conn.account,
        'scopes', coalesce(conn.scopes, '[]'), 'lastSync', conn.last_sync, 'error', conn.error_code,
        'calendars', calendars, 'events', events, 'windowStart', conn.window_start, 'windowEnd', conn.window_end);
    when 'select' then
      if conn.owner_id is null or jsonb_typeof(payload->'calendars') is distinct from 'array' then
        raise exception 'Invalid selection';
      end if;
      for choice in select value from jsonb_array_elements(payload->'calendars') loop
        update fieldwork_google.calendars set visible = (choice->>'visible')::boolean, busy = (choice->>'busy')::boolean
          where owner_id = expected_owner and calendar_id = choice->>'id';
        if not found then raise exception 'Unknown calendar'; end if;
      end loop;
      delete from fieldwork_google.events e using fieldwork_google.calendars c
        where e.owner_id = expected_owner and c.owner_id = e.owner_id and c.calendar_id = e.calendar_id
          and not c.visible and not c.busy;
      update fieldwork_google.connections set refresh_ticket = null where owner_id = expected_owner;
    when 'startSync' then
      update fieldwork_google.connections set refresh_ticket = gen_random_uuid()
        where owner_id = expected_owner and generation = (payload->>'generation')::uuid returning refresh_ticket into ticket;
      if not found then return null; end if;
      select coalesce(jsonb_agg(jsonb_build_object('id', c.calendar_id, 'visible', c.visible, 'busy', c.busy)), '[]')
        into calendars from fieldwork_google.calendars c where c.owner_id = expected_owner;
      return jsonb_build_object('ticket', ticket, 'calendars', calendars);
    when 'finishSync' then
      if conn.owner_id is null or conn.generation is distinct from (payload->>'generation')::uuid
        or conn.refresh_ticket is null or conn.refresh_ticket is distinct from (payload->>'ticket')::uuid
      then return 'false'::jsonb; end if;
      -- A full, bounded snapshot is installed in one transaction. Empty / cancelled instances disappear.
      insert into fieldwork_google.calendars (owner_id, calendar_id, details)
        select expected_owner, c->>'id', c - 'visible' - 'busy' from jsonb_array_elements(payload->'calendars') c
        on conflict (owner_id, calendar_id) do update set details = excluded.details;
      delete from fieldwork_google.calendars c where c.owner_id = expected_owner and not exists (
        select 1 from jsonb_array_elements(payload->'calendars') item where item->>'id' = c.calendar_id);
      delete from fieldwork_google.events where owner_id = expected_owner;
      insert into fieldwork_google.events (owner_id, calendar_id, event_id, details)
        select expected_owner, e->>'calendarId', e->>'id', e from jsonb_array_elements(payload->'events') e
          join fieldwork_google.calendars c on c.owner_id = expected_owner and c.calendar_id = e->>'calendarId'
          and (c.visible or c.busy);
      update fieldwork_google.connections set last_sync = now(), window_start = (payload->>'windowStart')::timestamptz,
        window_end = (payload->>'windowEnd')::timestamptz, error_code = null, refresh_ticket = null
        where owner_id = expected_owner;
      return 'true'::jsonb;
    when 'fail', 'failSync' then
      update fieldwork_google.connections set error_code = payload->>'code'
        where owner_id = expected_owner and generation = (payload->>'generation')::uuid
          and (operation = 'fail' or refresh_ticket = (payload->>'ticket')::uuid);
    else raise exception 'Unknown integration operation';
  end case;
  return null;
end $$;
revoke all on function public.google_calendar_store(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.google_calendar_store(uuid, text, jsonb) to service_role;
