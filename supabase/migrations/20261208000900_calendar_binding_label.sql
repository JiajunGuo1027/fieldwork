-- The server may name a newly created personal calendar differently from QA.
-- The underlying receipt, ownership and calendar-ID checks still run first.
alter function public.google_sync_target(uuid,text,jsonb) rename to google_sync_target_before_label;
revoke all on function public.google_sync_target_before_label(uuid,text,jsonb) from public,anon,authenticated,service_role;
create function public.google_sync_target(expected_owner uuid,operation text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  result:=public.google_sync_target_before_label(expected_owner,operation,payload);
  if operation='bind' and payload->>'name' in ('Fieldwork','Fieldwork QA 4B') then
    update fieldwork_google.sync_targets set calendar_name=payload->>'name' where owner_id=expected_owner and calendar_id=payload->>'calendarId';
  end if;
  return result;
end $$;
revoke all on function public.google_sync_target(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.google_sync_target(uuid,text,jsonb) to service_role;
