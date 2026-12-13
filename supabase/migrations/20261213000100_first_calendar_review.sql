-- Preserve prior, explicitly established 4B bindings. New bindings start paused.
alter table fieldwork_google.sync_targets add column review_required boolean not null default false;
alter function public.google_sync_target(uuid,text,jsonb) rename to google_sync_target_before_review;
revoke all on function public.google_sync_target_before_review(uuid,text,jsonb) from public,anon,authenticated,service_role;

create function public.google_sync_target(expected_owner uuid,operation text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  result jsonb;
  required boolean;
  generation_id uuid;
  candidates jsonb;
  snapshot text;
  total bigint;
  ids jsonb;
begin
  if expected_owner is null then raise exception 'Missing owner'; end if;
  -- Same lock order as calendar edits, portable restore and event mapping.
  if operation='approve' then
    perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,41));
  if operation='bind' then
    result:=public.google_sync_target_before_review(expected_owner,operation,payload);
    -- The old bind and this pause are one transaction. Pausing also stops the job.
    update fieldwork_google.sync_targets set enabled=false,review_required=true
      where owner_id=expected_owner;
    return result;
  end if;
  select review_required into required from fieldwork_google.sync_targets where owner_id=expected_owner;
  if operation='approve' and required is not true then return 'false'; end if;
  if required and operation in ('enable','begin','guard') then
    raise exception 'Review first sync before enabling';
  end if;
  if required is not true or operation not in ('status','approve') then
    return public.google_sync_target_before_review(expected_owner,operation,payload);
  end if;

  -- Existing checks cover account mismatch, scope and ownership. No credentials
  -- or event text other than the title are part of the preview response.
  result:=public.google_sync_target_before_review(expected_owner,'status','{}');
  if result->>'calendarId' is null then
    if operation='approve' then return 'false'; end if;
    return result;
  end if;
  select generation into generation_id from fieldwork_google.connections where owner_id=expected_owner;
  select count(*),
    coalesce(jsonb_agg(jsonb_build_object(
        'id',b.id,'title',b.title,'start',b.starts_at,'end',b.ends_at,'zone',b.timezone,
        'allDay',b.all_day,'series',b.recurrence_rule is not null,'task',b.task_id is not null)
      order by b.starts_at,b.id) filter (where b.google_sync is not false and b.event_source='local'
        and b.external_calendar_id is null and b.external_event_id is null),'[]'::jsonb),
    encode(sha256(convert_to(jsonb_build_array(expected_owner,generation_id,result->>'calendarId',
      jsonb_agg(jsonb_build_array(b.id,b.revision) order by b.id))::text,'UTF8')),'hex')
  into total,candidates,snapshot
  from public.scheduled_blocks b where b.owner_id=expected_owner;
  if operation='status' then
    return result || jsonb_build_object('initialReview',jsonb_build_object(
      'total',total,'items',candidates,'digest',snapshot));
  end if;

  ids:=payload->'ids';
  if payload->'confirmed' is distinct from 'true'::jsonb
    or payload->>'digest' is distinct from snapshot
    or payload->>'generation' is distinct from generation_id::text
    or jsonb_typeof(ids) is distinct from 'array' then return 'false'; end if;
  if jsonb_array_length(ids)>5000 or jsonb_array_length(ids)<>(
    select count(*) from jsonb_array_elements(candidates) e where ids ? (e->>'id')
  ) then return 'false'; end if;
  -- Explicitly selected legacy rows become eligible. Clear even pre-connection
  -- task defaults when unchecked. Leave untouched local rows and their revisions alone.
  update public.scheduled_blocks b set google_sync=(ids ? b.id::text)
    where b.owner_id=expected_owner and (b.google_sync is true)<>(ids ? b.id::text);
  update fieldwork_google.sync_targets set review_required=false where owner_id=expected_owner;
  return public.google_sync_target_before_review(expected_owner,'enable',payload);
end $$;
revoke all on function public.google_sync_target(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.google_sync_target(uuid,text,jsonb) to service_role;
