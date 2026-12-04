-- Google revocation can invalidate every token for the same Google user and OAuth project.
-- Keep that grant exclusive and serialize reassignment while the network revocation is pending.
create unique index google_primary_account on fieldwork_google.connections (lower(account));
-- The provider callback stages the encrypted code until the initiating Fieldwork user
-- proves their active signed-in session on the same browser.
alter table fieldwork_google.attempts add column code_cipher text;
create table fieldwork_google.revocations (
  account_hash bytea primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  claim uuid not null default gen_random_uuid(),
  expires_at timestamptz not null
);
alter table fieldwork_google.revocations enable row level security;
revoke all on fieldwork_google.revocations from public, anon, authenticated;

alter function public.google_calendar_store(uuid, text, jsonb) set schema fieldwork_google;
alter function fieldwork_google.google_calendar_store(uuid, text, jsonb) rename to store_core;
revoke all on function fieldwork_google.store_core(uuid, text, jsonb) from public, anon, authenticated, service_role;

create function public.google_calendar_store(expected_owner uuid, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account_key text;
  digest_key bytea;
  reservation uuid;
  token jsonb;
  staged jsonb;
begin
  if operation not in ('begin', 'stage', 'claimStaged', 'consume', 'connect', 'disconnect', 'finishDisconnect') then
    return fieldwork_google.store_core(expected_owner, operation, payload);
  end if;
  if expected_owner is null then raise exception 'Missing owner'; end if;
  perform pg_advisory_xact_lock(hashtextextended(expected_owner::text, 41));

  if operation = 'begin' then
    perform fieldwork_google.store_core(expected_owner, operation, payload);
    update fieldwork_google.attempts set code_cipher = null where owner_id = expected_owner;
    return null;
  elsif operation = 'stage' then
    update fieldwork_google.attempts set code_cipher = payload->>'codeCipher'
      where owner_id = expected_owner and state_hash = payload->>'stateHash' and browser_hash = payload->>'browserHash'
        and not claimed and code_cipher is null and expires_at > now() and length(payload->>'codeCipher') > 0;
    return to_jsonb(found);
  elsif operation = 'claimStaged' then
    select jsonb_build_object('verifierCipher', verifier_cipher, 'codeCipher', code_cipher) into staged
      from fieldwork_google.attempts where owner_id = expected_owner and state_hash = payload->>'stateHash'
        and browser_hash = payload->>'browserHash' and not claimed and code_cipher is not null and expires_at > now();
    if found then
      update fieldwork_google.attempts set claimed = true, code_cipher = null, verifier_cipher = ''
        where owner_id = expected_owner;
    end if;
    return staged;
  elsif operation = 'consume' then
    if exists(select 1 from fieldwork_google.attempts where owner_id = expected_owner and code_cipher is not null) then
      return null;
    end if;
    return fieldwork_google.store_core(expected_owner, operation, payload);
  end if;

  if operation = 'finishDisconnect' then
    delete from fieldwork_google.revocations where owner_id = expected_owner and claim = (payload->>'claim')::uuid;
    return null;
  end if;
  if operation = 'connect' then
    account_key := lower(payload->>'account');
    if account_key is null or account_key = '' then raise exception 'Missing Google account'; end if;
  else
    select lower(account) into account_key from fieldwork_google.connections where owner_id = expected_owner;
  end if;

  if account_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(account_key, 42));
    digest_key := sha256(convert_to(account_key, 'UTF8'));
    delete from fieldwork_google.revocations where expires_at <= now();
  end if;
  if operation = 'connect' then
    -- The UI requires an explicit disconnect before replacing any existing grant.
    if exists(select 1 from fieldwork_google.connections where lower(account) = account_key or owner_id = expected_owner)
      or exists(select 1 from fieldwork_google.revocations where account_hash = digest_key)
    then return 'false'::jsonb; end if;
    return fieldwork_google.store_core(expected_owner, operation, payload);
  end if;

  token := fieldwork_google.store_core(expected_owner, 'disconnect', '{}');
  if token is null then return null; end if;
  insert into fieldwork_google.revocations(account_hash, owner_id, expires_at)
    values (digest_key, expected_owner, now() + interval '2 minutes') returning claim into reservation;
  return jsonb_build_object('tokenCipher', token, 'claim', reservation);
end $$;
revoke all on function public.google_calendar_store(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.google_calendar_store(uuid, text, jsonb) to service_role;
