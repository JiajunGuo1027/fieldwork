-- A fresh browser-bound grant may replace only the same still-connected owner,
-- Google account and generation captured when the consent attempt started.
alter table fieldwork_google.attempts add prior_generation uuid;
alter function public.google_calendar_store(uuid,text,jsonb) rename to google_calendar_store_before_renewal;
revoke all on function public.google_calendar_store_before_renewal(uuid,text,jsonb) from public,anon,authenticated,service_role;
create function public.google_calendar_store(expected_owner uuid,operation text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; prior uuid;
begin
  if operation not in ('begin','connect') then return public.google_calendar_store_before_renewal(expected_owner,operation,payload); end if;
  perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,41));
  if operation='begin' then
    result:=public.google_calendar_store_before_renewal(expected_owner,operation,payload);
    update fieldwork_google.attempts set prior_generation=(select generation from fieldwork_google.connections where owner_id=expected_owner) where owner_id=expected_owner;
    return result;
  end if;
  select prior_generation into prior from fieldwork_google.attempts where owner_id=expected_owner and state_hash=payload->>'stateHash' and claimed and expires_at>clock_timestamp();
  if prior is null then return public.google_calendar_store_before_renewal(expected_owner,operation,payload); end if;
  update fieldwork_google.connections set token_cipher=payload->>'tokenCipher',generation=gen_random_uuid(),scopes=payload->'scopes',error_code=null,refresh_ticket=null
    where owner_id=expected_owner and generation=prior and lower(account)=lower(payload->>'account');
  if not found then return 'false'; end if;
  delete from fieldwork_google.attempts where owner_id=expected_owner;
  update fieldwork_google.sync_targets set enabled=false,cursor_token=null,lease=null,lease_until=null where owner_id=expected_owner;
  return 'true';
end $$;
revoke all on function public.google_calendar_store(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.google_calendar_store(uuid,text,jsonb) to service_role;
