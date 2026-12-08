-- Unknown is retained on previously mapped events until their first full provider read.
create function public.valid_calendar_reminders(v jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare r jsonb;
begin
  if v is null then return true; end if;
  if jsonb_typeof(v)<>'object' or (v - 'useDefault' - 'overrides') <> '{}'::jsonb
     or jsonb_typeof(v->'useDefault') is distinct from 'boolean'
     or jsonb_typeof(v->'overrides') is distinct from 'array' then return false; end if;
  if jsonb_array_length(v->'overrides')>5 or ((v->>'useDefault')::boolean and jsonb_array_length(v->'overrides')>0) then return false; end if;
  for r in select value from jsonb_array_elements(v->'overrides') loop
    if jsonb_typeof(r)<>'object' or (r-'method'-'minutes')<>'{}'::jsonb
       or coalesce(r->>'method','') not in ('popup','email')
       or jsonb_typeof(r->'minutes') is distinct from 'number'
       or (r->>'minutes') !~ '^[0-9]{1,5}$' then return false; end if;
    if (r->>'minutes')::integer>40320 then return false; end if;
  end loop;
  return true;
end $$;
alter table public.scheduled_blocks add calendar_reminders jsonb check(public.valid_calendar_reminders(calendar_reminders));
alter table public.calendar_exceptions add calendar_reminders jsonb check(public.valid_calendar_reminders(calendar_reminders));
update public.scheduled_blocks set calendar_reminders=jsonb_build_object('useDefault',false,'overrides',jsonb_build_array(jsonb_build_object('method','popup','minutes',reminder_minutes))) where reminder_minutes between 0 and 40320;
update public.calendar_exceptions set calendar_reminders=jsonb_build_object('useDefault',false,'overrides',jsonb_build_array(jsonb_build_object('method','popup','minutes',reminder_minutes))) where reminder_minutes between 0 and 40320;
update fieldwork_google.sync_targets set cursor_token=null;

alter function fieldwork_google.sync_block(public.scheduled_blocks) rename to sync_block_before_reminders;
create function fieldwork_google.sync_block(b public.scheduled_blocks) returns jsonb language sql immutable set search_path='' as $$
  select fieldwork_google.sync_block_before_reminders(b) || jsonb_build_object('calendar_reminders',b.calendar_reminders,'reminder_minutes',b.reminder_minutes)
$$;
revoke all on function fieldwork_google.sync_block(public.scheduled_blocks) from public,anon,authenticated,service_role;

alter function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean) rename to change_calendar_event_before_reminders;
create function public.change_calendar_event(expected_owner uuid,item jsonb,previous_revision uuid,occurrence integer,remove_event boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare v jsonb:=item->'calendar_reminders'; bid uuid:=(item->>'id')::uuid;
begin
  perform public.change_calendar_event_before_reminders(expected_owner,item,previous_revision,occurrence,remove_event);
  if remove_event or v is null or v='null' then return; end if;
  if occurrence is null then
    update public.scheduled_blocks set calendar_reminders=v where owner_id=expected_owner and id=bid and calendar_reminders is distinct from v;
  else
    update public.calendar_exceptions set calendar_reminders=v where owner_id=expected_owner and block_id=bid and ordinal=occurrence and calendar_reminders is distinct from v;
  end if;
end $$;
revoke all on function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean) from public,anon;
grant execute on function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean) to authenticated;

alter function public.google_event_mapping(uuid,text,jsonb) rename to google_event_mapping_before_reminders;
revoke all on function public.google_event_mapping_before_reminders(uuid,text,jsonb) from public,anon,authenticated,service_role;
create function public.google_event_mapping(expected_owner uuid,operation text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; v jsonb; bid uuid;
begin
  if operation='settle' then perform set_config('fieldwork.google_apply','on',true); end if;
  result:=public.google_event_mapping_before_reminders(expected_owner,operation,payload);
  if operation='settle' and (payload->>'writeLocal')::boolean then
    bid:=(payload->>'blockId')::uuid;
    v:=payload#>'{local,calendar_reminders}';
    if v is not null then
      update public.scheduled_blocks set calendar_reminders=v,reminder_minutes=case when jsonb_array_length(v->'overrides')=1 and v#>>'{overrides,0,method}'='popup' then (v#>>'{overrides,0,minutes}')::int end
        where owner_id=expected_owner and id=bid and calendar_reminders is distinct from v;
    end if;
    update public.calendar_exceptions e set calendar_reminders=j->'calendar_reminders',reminder_minutes=case when jsonb_array_length(j#>'{calendar_reminders,overrides}')=1 and j#>>'{calendar_reminders,overrides,0,method}'='popup' then (j#>>'{calendar_reminders,overrides,0,minutes}')::int end
      from jsonb_array_elements(payload->'exceptions') j where e.owner_id=expected_owner and e.block_id=bid and e.ordinal=(j->>'ordinal')::int
      and j ? 'calendar_reminders' and e.calendar_reminders is distinct from j->'calendar_reminders';
    update fieldwork_google.event_maps m set synced_revision=b.revision from public.scheduled_blocks b
      where (b.owner_id,b.id)=(expected_owner,bid) and (m.owner_id,m.block_id)=(expected_owner,bid) and m.synced_revision is distinct from b.revision;
  end if;
  return result;
end $$;
revoke all on function public.google_event_mapping(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.google_event_mapping(uuid,text,jsonb) to service_role;

alter function public.restore_workspace(uuid,jsonb) rename to restore_workspace_before_reminders;
create function public.restore_workspace(expected_owner uuid,backup jsonb) returns void language plpgsql security invoker set search_path='' as $$
begin
  perform public.restore_workspace_before_reminders(expected_owner,backup);
  update public.scheduled_blocks b set calendar_reminders=v->'calendar_reminders' from jsonb_array_elements(backup->'blocks') v
    where b.owner_id=expected_owner and b.id=(v->>'id')::uuid and jsonb_typeof(v->'calendar_reminders')='object';
  update public.calendar_exceptions e set calendar_reminders=v->'calendar_reminders' from jsonb_array_elements(backup->'exceptions') v
    where e.owner_id=expected_owner and e.block_id=(v->>'block_id')::uuid and e.ordinal=(v->>'ordinal')::integer and jsonb_typeof(v->'calendar_reminders')='object';
end $$;
revoke all on function public.restore_workspace(uuid,jsonb) from public,anon;
grant execute on function public.restore_workspace(uuid,jsonb) to authenticated;
