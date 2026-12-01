begin;
alter table public.projects
 add description text not null default '',
 add color text not null default '#48765f' check(color ~ '^#[0-9a-fA-F]{6}$'),
 add status text not null default 'Active' check(status in ('Active','On hold','Completed')),
 add sort_order integer not null default 0,
 add archived_at timestamptz;
create table public.milestones (
 owner_id uuid not null default auth.uid(), id uuid not null default gen_random_uuid(),
 project_id uuid not null, title text not null check(length(trim(title)) between 1 and 160),
 description text not null default '', due date, sort_order integer not null default 0,
 archived_at timestamptz, created_at timestamptz not null default now(),
 primary key(owner_id,id), unique(owner_id,project_id,id),
 foreign key(owner_id,project_id) references public.projects
);
alter table public.tasks
 add description text not null default '', add milestone_id uuid, add parent_id uuid,
 add due_at timestamptz, add check(due is null or due_at is null),
 add estimated_minutes integer check(estimated_minutes>=0), add actual_minutes integer check(actual_minutes>=0),
 add notes text not null default '', add reference_links text[] not null default '{}',
 add completed_at timestamptz, add archived_at timestamptz, add sort_order integer not null default 0,
 add check(milestone_id is null or project_id is not null),
 add foreign key(owner_id,project_id,milestone_id) references public.milestones(owner_id,project_id,id),
 add foreign key(owner_id,parent_id) references public.tasks deferrable initially deferred;
alter table public.tasks disable trigger stamp_task;
update public.tasks set completed_at=updated_at where status='Completed';
alter table public.tasks enable trigger stamp_task;
alter table public.tasks add check((status='Completed')=(completed_at is not null));
create function public.task_completion() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='Completed' then new.completed_at=coalesce(new.completed_at,now());
 else new.completed_at=null; end if;
 return new;
end $$;
create trigger task_completion before insert or update on public.tasks for each row execute function public.task_completion();
create table public.task_dependencies (
 owner_id uuid not null default auth.uid(), task_id uuid not null, requires_id uuid not null,
 primary key(owner_id,task_id,requires_id), check(task_id<>requires_id),
 foreign key(owner_id,task_id) references public.tasks on delete cascade,
 foreign key(owner_id,requires_id) references public.tasks on delete cascade
);
create index tasks_parent on public.tasks(owner_id,parent_id);
create index tasks_milestone on public.tasks(owner_id,milestone_id);
create index dependencies_target on public.task_dependencies(owner_id,requires_id);
do $$
declare t text;
begin
 foreach t in array array['milestones','task_dependencies'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy own_rows on public.%I to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()))',t);
 end loop;
end $$;

-- Serialize changes to one owner's graph, including direct PostgREST writes.
create function public.lock_research_owner() returns trigger language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(coalesce(new.owner_id,old.owner_id)::text,0));
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
do $$declare t text;
begin
 foreach t in array array['projects','milestones','tasks','task_dependencies'] loop
  execute format('create trigger lock_graph before insert or update or delete on public.%I for each row execute function public.lock_research_owner()',t);
 end loop;
end $$;
create function public.check_task_tree() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select from public.tasks child join public.tasks parent on (parent.owner_id,parent.id)=(child.owner_id,child.parent_id)
  where child.owner_id=new.owner_id and (child.id=new.id or parent.id=new.id)
  and (child.project_id,child.milestone_id) is distinct from (parent.project_id,parent.milestone_id))
 then raise exception 'Parent and subtask must share project and milestone'; end if;
 if exists(with recursive ancestors(id) as (
  select parent_id from public.tasks where owner_id=new.owner_id and id=new.id
  union select t.parent_id from public.tasks t join ancestors a on t.id=a.id where t.owner_id=new.owner_id
 ) select from ancestors where id=new.id) then raise exception 'Parent cycle'; end if;
 return null;
end $$;
create constraint trigger validate_tree after insert or update of parent_id,milestone_id,project_id on public.tasks
 deferrable initially deferred for each row execute function public.check_task_tree();
create function public.check_dependency() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(with recursive prerequisites(id) as (
  select requires_id from public.task_dependencies where owner_id=new.owner_id and task_id=new.task_id
  union select e.requires_id from public.task_dependencies e join prerequisites p on e.task_id=p.id where e.owner_id=new.owner_id
 ) select from prerequisites where id=new.task_id) then raise exception 'Dependency cycle'; end if;
 return null;
end $$;
create constraint trigger validate_dependencies after insert or update on public.task_dependencies
 deferrable initially deferred for each row execute function public.check_dependency();

-- Each detail save commits the task and its outgoing dependency set together.
create function public.save_research_task(expected_owner uuid, item jsonb, prerequisites uuid[], previous_stamp timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare t public.tasks; stored public.tasks;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 select * into t from jsonb_populate_record(null::public.tasks,item);
 if previous_stamp is null then
  insert into public.tasks(id,title,description,project_id,milestone_id,parent_id,status,priority,due,due_at,
   estimated_minutes,actual_minutes,notes,reference_links,source,sort_order)
  values(t.id,t.title,t.description,t.project_id,t.milestone_id,t.parent_id,t.status,t.priority,t.due,t.due_at,
   t.estimated_minutes,t.actual_minutes,t.notes,t.reference_links,t.source,t.sort_order);
 else
  select * into strict stored from public.tasks where owner_id=expected_owner and id=t.id for update;
  if stored.updated_at<>previous_stamp then raise exception 'Task changed. Reopen its details.'; end if;
  update public.tasks set title=t.title,description=t.description,project_id=t.project_id,milestone_id=t.milestone_id,
   parent_id=t.parent_id,status=t.status,priority=t.priority,due=t.due,due_at=t.due_at,estimated_minutes=t.estimated_minutes,
   actual_minutes=t.actual_minutes,notes=t.notes,reference_links=t.reference_links,source=t.source,sort_order=t.sort_order
   where owner_id=expected_owner and id=t.id;
 end if;
 delete from public.task_dependencies where owner_id=expected_owner and task_id=t.id;
 insert into public.task_dependencies(task_id,requires_id) select t.id,unnest(prerequisites);
end $$;

alter function public.workspace_snapshot() rename to workspace_base_snapshot;
create function public.workspace_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
select public.workspace_base_snapshot() || jsonb_build_object('version',2,
 'milestones',coalesce((select jsonb_agg(to_jsonb(m)-'owner_id' order by m.id) from public.milestones m),'[]'),
 'dependencies',coalesce((select jsonb_agg(to_jsonb(e)-'owner_id' order by e.task_id,e.requires_id) from public.task_dependencies e),'[]'));
$$;
alter function public.restore_workspace(uuid,jsonb) rename to restore_workspace_v1;
create function public.restore_workspace(expected_owner uuid,backup jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare k text; row_data jsonb; cols text; src text;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 if backup->'version'='1'::jsonb then perform public.restore_workspace_v1(expected_owner,backup); return; end if;
 if backup->'version' is distinct from '2'::jsonb then raise exception 'Unsupported backup version'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 if exists(select from public.projects) or exists(select from public.tasks) or exists(select from public.scheduled_blocks)
  or exists(select from public.suggestions) then raise exception 'Restore requires an empty workspace'; end if;
 -- Only explicit collection names can become identifiers. All ownership comes from auth.uid().
 foreach k in array array['projects','milestones','tasks','scheduled_blocks','suggestions','task_dependencies'] loop
  src=case k when 'scheduled_blocks' then 'blocks' when 'task_dependencies' then 'dependencies' else k end;
  if jsonb_typeof(backup->src) is distinct from 'array' then raise exception 'Missing collection %',src; end if;
  select string_agg(quote_ident(column_name),',' order by ordinal_position) into cols
   from information_schema.columns where table_schema='public' and table_name=k and column_name<>'owner_id';
  execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I,$1)',k,cols) using backup->src;
 end loop;
 row_data=backup->'preferences';
 insert into public.preferences(theme,locale) values(row_data->>'theme',row_data->>'locale')
 on conflict(owner_id) do update set theme=excluded.theme,locale=excluded.locale;
end $$;
revoke all on function public.save_research_task(uuid,jsonb,uuid[],timestamptz),public.workspace_snapshot(),public.restore_workspace(uuid,jsonb) from public,anon;
grant execute on function public.save_research_task(uuid,jsonb,uuid[],timestamptz),public.workspace_snapshot(),public.restore_workspace(uuid,jsonb) to authenticated;
commit;
