-- Assistant batches are applied in array order. A shared transaction timestamp
-- and random UUIDs cannot preserve that sequence among siblings.
begin;
set local lock_timeout = '5s';

create or replace function fieldwork_ai.edit(k text, rid uuid, prior jsonb, patch jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); v jsonb; deps uuid[]; cols text[]; tail integer;
begin
 cols:=case k when 'project' then array['title','objective','status']
  when 'milestone' then array['title','due']
  when 'task' then array['title','priority','status','due','due_at','estimated_minutes']
  when 'block' then array['title','starts_at','ends_at','calendar_reminders'] end;
 if prior is null then
  cols:=cols||case k when 'task' then array['project_id','milestone_id','parent_id'] when 'milestone' then array['project_id']
    when 'block' then array['task_id','google_sync','all_day'] else array[]::text[] end;
 end if;
 if u is null or cols is null or jsonb_typeof(patch) is distinct from 'object' or patch-cols<>'{}' or patch='{}' then raise exception 'invalid_fields'; end if;
 v:=coalesce(prior,'{}'::jsonb)||patch||jsonb_build_object('id',rid);
 if prior->>'archived_at' is not null then raise exception 'archived'; end if;
 if k='project' or k='milestone' then
   if prior is not null then perform public.change_research_header(u,k||'s',prior,patch);
   elsif k='project' then insert into public.projects(id,title,objective,status) values(rid,v->>'title',coalesce(v->>'objective',''),coalesce(v->>'status','Active'));
   else insert into public.milestones(id,project_id,title,due) values(rid,(v->>'project_id')::uuid,v->>'title',(v->>'due')::date); end if;
 elsif k='task' then
   v:='{"description":"","status":"Not Started","priority":"P2","notes":"","reference_links":[],"sort_order":0,"source":"AI"}'::jsonb||v;
   if prior is null then
     -- The submission/approval holds this owner's transaction lock. Earlier
     -- inserts in the same plan are visible here. Include archived siblings,
     -- matching reorder_research, and never renumber existing rows.
     select coalesce(max(t.sort_order),0) into tail
       from public.tasks t
      where t.owner_id=u and (t.project_id,t.milestone_id,t.parent_id) is not distinct from
        ((v->>'project_id')::uuid,(v->>'milestone_id')::uuid,(v->>'parent_id')::uuid);
     if tail=2147483647 then raise exception 'task_order_full'; end if;
     v:=v||jsonb_build_object('sort_order',tail+1);
   end if;
   select coalesce(array_agg(requires_id),'{}') into deps from public.task_dependencies where owner_id=u and task_id=rid;
   perform public.save_research_task(u,v,deps,(prior->>'updated_at')::timestamptz);
 elsif k='block' then
   if prior->>'recurrence_rule' is not null or prior->>'event_source'<>'local' or prior->>'external_event_id' is not null
    or prior->>'external_calendar_id' is not null or prior->>'timezone'<>'Asia/Hong_Kong'
    or (fieldwork_ai.busy()->'protected') ? rid::text then raise exception 'protected_event'; end if;
   v:='{"description":"","notes":"","location":"","category":"Research","all_day":false,"google_sync":false}'::jsonb||v;
   perform public.change_calendar_event(u,v,(prior->>'revision')::uuid,null,false);
   if patch ? 'calendar_reminders' and patch->'calendar_reminders'='null' then
     update public.scheduled_blocks set calendar_reminders=null where owner_id=u and id=rid and calendar_reminders is not null;
   end if;
 end if;
end $$;

-- Return the same sibling order to the assistant. Sort only the projection,
-- after the original context has computed the snapshot basis and row hashes.
create or replace function public.assistant_context(receipt_id text default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare ctx jsonb; ordered_tasks jsonb;
begin
  perform fieldwork_ai.this_device();
  ctx:=fieldwork_ai.assistant_context(receipt_id);
  select coalesce(jsonb_agg(t order by
    t->>'project_id', t->>'milestone_id' nulls first, t->>'parent_id' nulls first,
    (t->>'sort_order')::integer, (t->>'created_at')::timestamptz, (t->>'id')::uuid), '[]'::jsonb)
    into ordered_tasks from jsonb_array_elements(ctx#>'{workspace,tasks}') as items(t);
  return jsonb_set(ctx,'{workspace,tasks}',ordered_tasks);
end $$;

commit;
