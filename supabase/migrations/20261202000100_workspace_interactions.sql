alter table public.tasks drop constraint tasks_source_check;
alter table public.tasks add constraint tasks_source_check check (source in ('Manual','Gmail','Outlook','AI','Research Idea'));

-- One owner lock covers the subtree read, optimistic comparison and single UPDATE.
create function public.move_task_tree(expected_owner uuid, root_id uuid, destination_project uuid,
 destination_milestone uuid, expected_tree jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare stamps jsonb;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 if destination_project is not null and not exists(select from public.projects where owner_id=expected_owner and id=destination_project and archived_at is null)
 or destination_milestone is not null and not exists(select from public.milestones where owner_id=expected_owner and id=destination_milestone and project_id=destination_project and archived_at is null)
 then raise exception 'Invalid destination'; end if;
 with recursive tree as (
 select id,updated_at from public.tasks where owner_id=expected_owner and id=root_id
 union all select t.id,t.updated_at from public.tasks t join tree p on t.parent_id=p.id where t.owner_id=expected_owner
 ) select jsonb_object_agg(id::text,updated_at) into stamps from tree;
 if stamps is null or stamps is distinct from expected_tree then raise exception 'Task tree changed. Reopen the move dialog.'; end if;
 update public.tasks set project_id=destination_project,milestone_id=destination_milestone,
 parent_id=case when id=root_id then null else parent_id end
 where owner_id=expected_owner and stamps ? id::text;
end $$;

create function public.reorder_research(expected_owner uuid, entity text, anchor uuid, previous_ids uuid[], ordered_ids uuid[]) returns void
language plpgsql security invoker set search_path='' as $$
declare current_ids uuid[]; scope_project uuid; scope_milestone uuid; scope_parent uuid;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 if entity='projects' then
 select array_agg(id order by sort_order,created_at,id) into current_ids from public.projects where owner_id=expected_owner;
 elsif entity='milestones' then
 select project_id into strict scope_project from public.milestones where id=anchor and owner_id=expected_owner;
 select array_agg(id order by sort_order,created_at,id) into current_ids from public.milestones where owner_id=expected_owner and project_id=scope_project;
 elsif entity='tasks' then
 select project_id,milestone_id,parent_id into strict scope_project,scope_milestone,scope_parent from public.tasks where owner_id=expected_owner and id=anchor;
 select array_agg(id order by sort_order,created_at,id) into current_ids from public.tasks where owner_id=expected_owner and
 (project_id,milestone_id,parent_id) is not distinct from (scope_project,scope_milestone,scope_parent);
 else raise exception 'Unknown research entity'; end if;
 if current_ids is null or not(anchor=any(current_ids)) or current_ids is distinct from previous_ids or
 array(select unnest(current_ids) order by 1) is distinct from array(select unnest(ordered_ids) order by 1)
 then raise exception 'Research order changed. Refresh and retry.'; end if;
 execute format('update public.%I r set sort_order=i.pos::integer from unnest($1) with ordinality i(id,pos) where r.owner_id=$2 and r.id=i.id and r.sort_order<>i.pos',entity) using ordered_ids,expected_owner;
end $$;
revoke all on function public.move_task_tree(uuid,uuid,uuid,uuid,jsonb), public.reorder_research(uuid,text,uuid,uuid[],uuid[]) from public,anon;
grant execute on function public.move_task_tree(uuid,uuid,uuid,uuid,jsonb), public.reorder_research(uuid,text,uuid,uuid[],uuid[]) to authenticated;
