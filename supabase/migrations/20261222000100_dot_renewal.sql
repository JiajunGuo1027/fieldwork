-- Only an explicitly enrolled, already approved Dot session can move its own
-- inactivity deadline. New pairings (including replacement sessions) stay fixed.
begin;
set local lock_timeout = '5s';
alter table fieldwork_ai.devices
  add column rolling_since timestamptz,
  add column last_renewed_at timestamptz,
  add constraint dot_renewal_only check (
    (rolling_since is null and last_renewed_at is null) or
    (rolling_since is not null and approved_at is not null and rolling_since >= approved_at
      and agent='Dot' and access_level='routine'
      and (last_renewed_at is null or last_renewed_at >= rolling_since))
  );

create or replace function public.assistant_device(action text default 'status', agent_name text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d fieldwork_ai.devices; a fieldwork_ai.access; u uuid:=auth.uid();
begin
  if not fieldwork_ai.session_live() then raise exception 'sign_in'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,0));
  select * into a from fieldwork_ai.access where owner_id=u;
  d:=fieldwork_ai.this_device(false);
  if action='revoke' then
    update fieldwork_ai.devices set revoked_at=coalesce(revoked_at,clock_timestamp()) where owner_id=u and id=d.id;
    return jsonb_build_object('state','revoked');
  end if;
  if coalesce(a.mode,'off')='off' then raise exception 'assistant_off'; end if;
  if action='request' and d.id is null and agent_name in ('Dot','Work') then
    if (select count(*) from fieldwork_ai.devices where owner_id=u and epoch=a.epoch and
      revoked_at is null and expires_at>now() and approved_at is null)>=6 then raise exception 'device_limit'; end if;
    insert into fieldwork_ai.devices(owner_id,fingerprint,agent,epoch)
      values(u,fieldwork_ai.hash(to_jsonb(fieldwork_ai.sid())),agent_name,a.epoch) returning * into d;
  elsif action='activity' then
    -- Recheck after waiting for the same account lock as revoke and submit.
    d:=fieldwork_ai.this_device();
    if d.id is null or d.rolling_since is null or d.agent<>'Dot'
       or d.access_level<>'routine' or a.mode is distinct from 'auto'
       or agent_name is distinct from left(d.id::text,8) then
      raise exception 'device_inactive';
    end if;
    update fieldwork_ai.devices set last_renewed_at=statement_timestamp(),
      expires_at=greatest(expires_at, statement_timestamp()+interval '720 hours')
      where owner_id=u and id=d.id and epoch=a.epoch and revoked_at is null
        and expires_at>clock_timestamp() and rolling_since<=statement_timestamp()
        and fieldwork_ai.session_live()
      returning * into d;
    if not found then raise exception 'device_inactive'; end if;
  elsif action is distinct from 'status' then raise exception 'invalid_action'; end if;
  if d.id is null or d.revoked_at is not null or d.expires_at<=clock_timestamp() or d.epoch<>a.epoch
    then raise exception 'device_inactive'; end if;
  return jsonb_build_object('code',left(d.id::text,8),'agent',d.agent,
    'state',d.access_level,'expires',d.expires_at,'rolling',d.rolling_since is not null);
end $$;

-- CREATE OR REPLACE preserves the existing authenticated-only RPC privileges.
commit;
