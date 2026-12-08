-- Local eligibility is an explicit application decision. Provider identities and
-- sync cursors never come from a browser or from an imported workspace backup.
alter table public.scheduled_blocks add google_sync boolean, add google_transparent boolean;
alter table public.calendar_exceptions add google_transparent boolean;
create table fieldwork_google.event_maps (
  owner_id uuid not null references fieldwork_google.sync_targets on delete cascade,
  block_id uuid not null,
  remote_id text not null,
  binding uuid not null default gen_random_uuid(),
  source text not null check(source in ('local','google')),
  baseline jsonb, synced_revision uuid, etag text, ical_uid text,
  local_context jsonb,
  state text not null default 'pending' check(state in ('pending','synced','failed','conflict','held','deleted')),
  error_code text, conflict jsonb, decision text, version uuid not null default gen_random_uuid(),
  retired_ids text[] not null default '{}', last_synced timestamptz,
  primary key(owner_id,block_id), unique(owner_id,remote_id), unique(binding)
);
create table fieldwork_google.sync_resources (
  owner_id uuid not null references fieldwork_google.sync_targets on delete cascade,
  remote_id text not null, details jsonb not null, primary key(owner_id,remote_id)
);
create index sync_resource_parent on fieldwork_google.sync_resources(owner_id,(details->>'parent'));
alter table fieldwork_google.event_maps enable row level security;
alter table fieldwork_google.sync_resources enable row level security;
revoke all on fieldwork_google.event_maps,fieldwork_google.sync_resources from public,anon,authenticated,service_role;

create or replace function fieldwork_google.pause_on_disconnect() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update fieldwork_google.sync_targets set enabled=false,cursor_token=null,lease=null,lease_until=null where owner_id=old.owner_id;
  delete from fieldwork_google.sync_resources where owner_id=old.owner_id;
  update fieldwork_google.event_maps set decision=null,conflict=null,version=gen_random_uuid(),
    state=case when state='conflict' then 'pending' else state end where owner_id=old.owner_id;
  return old;
end $$;

alter function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean) rename to change_calendar_event_v4;
create function public.change_calendar_event(expected_owner uuid,item jsonb,previous_revision uuid,occurrence integer,remove_event boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare eligible boolean;
begin
  perform public.change_calendar_event_v4(expected_owner,item,previous_revision,occurrence,remove_event);
  if not remove_event and occurrence is null then
    eligible := case when jsonb_typeof(item->'google_sync')='boolean' then (item->>'google_sync')::boolean
      when previous_revision is null and item->>'task_id' is not null then true else null end;
    if eligible is not null then
      update public.scheduled_blocks set google_sync=eligible
        where owner_id=expected_owner and id=(item->>'id')::uuid and google_sync is distinct from eligible;
    end if;
  end if;
end $$;
revoke all on function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean) from public,anon;
grant execute on function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean) to authenticated;

create function fieldwork_google.hold_opted_out() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    update fieldwork_google.event_maps set local_context=jsonb_build_object(
      'task_id',old.task_id,'notes',old.notes,'category',old.category,'category_id',old.category_id,
      'color',old.color,'reminder_minutes',old.reminder_minutes,'event_source',old.event_source)
      where owner_id=old.owner_id and block_id=old.id;
  end if;
  if (tg_op='DELETE' and old.google_sync is not true) or (tg_op='UPDATE' and new.google_sync is not true) then
    update fieldwork_google.event_maps set state='held',decision=null,conflict=null,version=gen_random_uuid()
      where owner_id=old.owner_id and block_id=old.id;
  elsif tg_op='UPDATE' and new.google_sync and old.google_sync is not true then
    update fieldwork_google.event_maps set state='pending' where owner_id=old.owner_id and block_id=old.id and state='held';
  end if;
  return null;
end $$;
revoke all on function fieldwork_google.hold_opted_out() from public,anon,authenticated,service_role;
create trigger hold_opted_out after update of google_sync or delete on public.scheduled_blocks for each row
  execute function fieldwork_google.hold_opted_out();

create function public.pause_google_for_restore() returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign-in required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,41));
  update fieldwork_google.sync_targets set enabled=false,cursor_token=null,lease=null,lease_until=null where owner_id=uid;
  update fieldwork_google.event_maps set state='held',conflict=null,decision=null,version=gen_random_uuid() where owner_id=uid;
end $$;
revoke all on function public.pause_google_for_restore() from public,anon;
grant execute on function public.pause_google_for_restore() to authenticated;
alter function public.restore_workspace(uuid,jsonb) rename to restore_workspace_before_google_sync;
create function public.restore_workspace(expected_owner uuid,backup jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare cleaned jsonb:=backup;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
  perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
  perform public.pause_google_for_restore();
  if jsonb_typeof(backup->'blocks')='array' then
    cleaned:=jsonb_set(backup,'{blocks}',coalesce((select jsonb_agg(v || jsonb_build_object(
      'google_sync',null,'external_calendar_id',null,'external_event_id',null,'external_revision',null,
      'last_synced_at',null,'conflict_resolution',null,'sync_status','local'))
      from jsonb_array_elements(backup->'blocks') v),'[]'::jsonb));
  end if;
  perform public.restore_workspace_before_google_sync(expected_owner,cleaned);
end $$;
revoke all on function public.restore_workspace(uuid,jsonb) from public,anon;
grant execute on function public.restore_workspace(uuid,jsonb) to authenticated;

-- Used inside the service-only mapping RPC. Return only calendar fields that
-- are needed for reconciliation. Notes, task details and research records stay local.
create function fieldwork_google.sync_block(b public.scheduled_blocks) returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('id',b.id,'revision',b.revision,'title',b.title,'description',b.description,
    'location',b.location,'starts_at',b.starts_at,'ends_at',b.ends_at,'all_day',b.all_day,
    'timezone',b.timezone,'recurrence_rule',b.recurrence_rule,'google_transparent',b.google_transparent)
$$;
revoke all on function fieldwork_google.sync_block(public.scheduled_blocks) from public,anon,authenticated,service_role;

create function public.google_event_mapping(expected_owner uuid,operation text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=expected_owner; bid uuid; prefs jsonb; m fieldwork_google.event_maps; b public.scheduled_blocks;
  v jsonb; e jsonb; existing jsonb; items jsonb; cached jsonb; status_value text;
begin
  if uid is null then raise exception 'Missing owner'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  prefs:=public.google_sync_target(uid,'status','{}');
  if prefs is null or prefs ? 'accountMismatch' or prefs->>'calendarId' is null then
    if operation='status' then return '[]'; end if;
    raise exception 'Target unavailable';
  end if;
  if operation='status' then
    select coalesce(jsonb_agg(x order by x->>'blockId'),'[]') into items from (
      select jsonb_build_object('blockId',m1.block_id,'uid',m1.ical_uid,'remoteId',m1.remote_id,
        'state',case when m1.state='synced' and b1.revision is distinct from m1.synced_revision then 'pending' else m1.state end,
        'version',m1.version,'error',m1.error_code,'conflict',m1.conflict,'lastSynced',m1.last_synced) x
        from fieldwork_google.event_maps m1 left join public.scheduled_blocks b1 on (b1.owner_id,b1.id)=(m1.owner_id,m1.block_id)
        where m1.owner_id=uid and m1.state<>'deleted'
      union all
      select jsonb_build_object('blockId',b2.id,'state','pending') from public.scheduled_blocks b2
        where b2.owner_id=uid and b2.google_sync and not exists(select from fieldwork_google.event_maps m2 where (m2.owner_id,m2.block_id)=(uid,b2.id))
    ) s;
    return items;
  end if;
  if operation='resolve' then
    if payload->>'choice' not in ('local','google','later') or payload->>'choice' is null then raise exception 'Invalid decision'; end if;
    update fieldwork_google.event_maps set decision=nullif(payload->>'choice','later')
      where owner_id=uid and block_id=(payload->>'blockId')::uuid and version=(payload->>'version')::uuid and state='conflict';
    if not found then raise exception 'Conflict changed'; end if; return 'true';
  end if;
  perform public.google_sync_target(uid,'guard',payload);
  if operation='stage' then
    if jsonb_typeof(payload->'items') is distinct from 'array' then raise exception 'Invalid changes'; end if;
    if (payload->>'full')::boolean then delete from fieldwork_google.sync_resources where owner_id=uid; end if;
    for v in select value from jsonb_array_elements(payload->'items') loop
      select details into existing from fieldwork_google.sync_resources where owner_id=uid and remote_id=v->>'id';
      if v->'value'='null'::jsonb and existing is not null then
        v:=v || jsonb_build_object('parent',coalesce(v->>'parent',existing->>'parent'),'original',coalesce(v->>'original',existing->>'original'),
          'uid',coalesce(v->>'uid',existing->>'uid'));
      end if;
      insert into fieldwork_google.sync_resources values(uid,v->>'id',v)
        on conflict(owner_id,remote_id) do update set details=excluded.details;
    end loop;
    return 'true';
  elsif operation='work' then
    insert into fieldwork_google.event_maps(owner_id,block_id,remote_id,source)
      select uid,s.id,replace(gen_random_uuid()::text,'-',''),'local' from public.scheduled_blocks s
      where s.owner_id=uid and s.google_sync on conflict(owner_id,block_id) do nothing;
    insert into fieldwork_google.event_maps(owner_id,block_id,remote_id,source)
      select uid,gen_random_uuid(),r.remote_id,'google' from fieldwork_google.sync_resources r
      where r.owner_id=uid and r.details->>'parent' is null and (r.details->>'value' is not null or (r.details->>'unsupported')::boolean)
        and not exists(select from fieldwork_google.event_maps m2 where m2.owner_id=uid and r.remote_id=any(m2.retired_ids))
      on conflict(owner_id,remote_id) do nothing;
    select coalesce(jsonb_agg(jsonb_build_object('map',to_jsonb(mm)-array['owner_id','local_context','retired_ids'],'block',case when s.id is not null then fieldwork_google.sync_block(s) end,
      'exceptions',coalesce((select jsonb_agg(to_jsonb(ex)-array['owner_id','notes','category','category_id','color','reminder_minutes'])
        from public.calendar_exceptions ex where (ex.owner_id,ex.block_id)=(uid,mm.block_id)),'[]'))
      order by mm.last_synced nulls first,mm.block_id),'[]') into items
      from fieldwork_google.event_maps mm left join public.scheduled_blocks s on (s.owner_id,s.id)=(uid,mm.block_id)
      where mm.owner_id=uid and mm.state<>'held';
    select coalesce(jsonb_agg(details),'[]') into cached from fieldwork_google.sync_resources where owner_id=uid;
    return jsonb_build_object('items',items,'resources',cached);
  end if;
  bid:=(payload->>'blockId')::uuid;
  select * into strict m from fieldwork_google.event_maps where owner_id=uid and block_id=bid for update;
  select * into b from public.scheduled_blocks where owner_id=uid and id=bid for update;
  if m.state='held' or b.revision is distinct from (payload->>'revision')::uuid or m.version is distinct from (payload->>'version')::uuid
    then raise exception 'Event changed'; end if;
  if operation='check' then return to_jsonb(m.remote_id);
  elsif operation='rekey' then
    update fieldwork_google.event_maps set retired_ids=array_append(retired_ids,remote_id),remote_id=replace(gen_random_uuid()::text,'-',''),
      baseline=null,etag=null,ical_uid=null,source='local',state='pending',conflict=null,decision=null,version=gen_random_uuid()
      where owner_id=uid and block_id=bid;
    return 'true';
  elsif operation='issue' then
    status_value:=case when payload->>'error' is null then 'conflict' else 'failed' end;
    update fieldwork_google.event_maps set state=status_value,error_code=payload->>'error',conflict=payload->'conflict',
      decision=null,version=gen_random_uuid() where owner_id=uid and block_id=bid and
      (state is distinct from status_value or error_code is distinct from payload->>'error' or conflict is distinct from payload->'conflict' or decision is not null);
    return 'true';
  elsif operation<>'settle' then raise exception 'Unknown mapping operation'; end if;

  if (payload->>'writeLocal')::boolean then
    v:=payload->'local';
    if v is null or v='null' then delete from public.scheduled_blocks where owner_id=uid and id=bid;
    else
      insert into public.scheduled_blocks(owner_id,id,title,description,location,starts_at,ends_at,all_day,timezone,recurrence_rule,
          category,event_source,google_sync,google_transparent,task_id,notes,category_id,color,reminder_minutes)
        values(uid,bid,v->>'title',v->>'description',v->>'location',(v->>'starts_at')::timestamptz,(v->>'ends_at')::timestamptz,
          (v->>'all_day')::boolean,v->>'timezone',v->>'recurrence_rule',coalesce(m.local_context->>'category','Other'),
          coalesce(m.local_context->>'event_source','google'),true,(v->>'google_transparent')::boolean,
          (select id from public.tasks where owner_id=uid and id=(m.local_context->>'task_id')::uuid),
          coalesce(m.local_context->>'notes',''),
          (select id from public.calendar_categories where owner_id=uid and id=(m.local_context->>'category_id')::uuid),
          m.local_context->>'color',(m.local_context->>'reminder_minutes')::int)
        on conflict(owner_id,id) do update set title=excluded.title,description=excluded.description,location=excluded.location,
          starts_at=excluded.starts_at,ends_at=excluded.ends_at,all_day=excluded.all_day,timezone=excluded.timezone,
          recurrence_rule=excluded.recurrence_rule,google_transparent=excluded.google_transparent;
      delete from public.calendar_exceptions ex where ex.owner_id=uid and ex.block_id=bid and not exists(
        select from jsonb_array_elements(payload->'exceptions') j where (j->>'ordinal')::integer=ex.ordinal);
      for e in select value from jsonb_array_elements(payload->'exceptions') loop
        insert into public.calendar_exceptions(owner_id,block_id,ordinal,cancelled,title,starts_at,ends_at,all_day,description,notes,
          location,category,google_transparent) values(uid,bid,(e->>'ordinal')::integer,(e->>'cancelled')::boolean,e->>'title',
          (e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz,(e->>'all_day')::boolean,e->>'description','',e->>'location',
          coalesce(b.category,'Other'),(e->>'google_transparent')::boolean)
          on conflict(owner_id,block_id,ordinal) do update set cancelled=excluded.cancelled,title=excluded.title,starts_at=excluded.starts_at,
            ends_at=excluded.ends_at,all_day=excluded.all_day,description=excluded.description,location=excluded.location,google_transparent=excluded.google_transparent;
      end loop;
    end if;
  end if;
  update fieldwork_google.event_maps set baseline=nullif(payload->'basis','null'::jsonb),etag=payload->>'etag',ical_uid=coalesce(payload->>'uid',ical_uid),
    synced_revision=(select revision from public.scheduled_blocks where owner_id=uid and id=bid),
    state=case when payload->>'basis' is null then 'deleted' else 'synced' end,local_context=null,error_code=null,decision=null,conflict=null,
    last_synced=now(),version=gen_random_uuid() where owner_id=uid and block_id=bid;
  return 'true';
end $$;
revoke all on function public.google_event_mapping(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.google_event_mapping(uuid,text,jsonb) to service_role;
