begin;
alter table public.tasks add remaining_minutes integer check(remaining_minutes>=0);

alter function public.save_research_task(uuid,jsonb,uuid[],timestamptz) rename to save_research_task_v3;
create function public.save_research_task(expected_owner uuid,item jsonb,prerequisites uuid[],previous_stamp timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform public.save_research_task_v3(expected_owner,item,prerequisites,previous_stamp);
 if item ? 'remaining_minutes' then
  update public.tasks set remaining_minutes=(item->>'remaining_minutes')::int
   where owner_id=expected_owner and id=(item->>'id')::uuid and remaining_minutes is distinct from (item->>'remaining_minutes')::int;
 end if;
end $$;
revoke all on function public.save_research_task(uuid,jsonb,uuid[],timestamptz) from public,anon;
grant execute on function public.save_research_task(uuid,jsonb,uuid[],timestamptz) to authenticated;

create table public.daily_focus (
 owner_id uuid not null default auth.uid(), day date not null, task_id uuid not null,
 position integer not null check(position>=0), primary key(owner_id,day,task_id), unique(owner_id,day,position),
 foreign key(owner_id,task_id) references public.tasks on delete cascade
);
create table public.weekly_goals (
 owner_id uuid not null default auth.uid() references auth.users on delete cascade,
 id uuid not null default gen_random_uuid(), week_start date not null check(extract(isodow from week_start)=1),
 title text not null check(length(trim(title)) between 1 and 240), project_id uuid, milestone_id uuid, task_id uuid,
 check(num_nonnulls(project_id,milestone_id,task_id)<=1), primary key(owner_id,id),
 revision uuid not null default gen_random_uuid(),
 foreign key(owner_id,project_id) references public.projects on delete set null (project_id),
 foreign key(owner_id,milestone_id) references public.milestones on delete set null (milestone_id),
 foreign key(owner_id,task_id) references public.tasks on delete set null (task_id)
);
create index weekly_goals_owner_week on public.weekly_goals(owner_id,week_start);
create trigger goal_revision before update on public.weekly_goals for each row execute function public.calendar_revision();
do $$ declare t text; begin
 foreach t in array array['daily_focus','weekly_goals'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy own_rows on public.%I to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()))',t);
  execute format('create trigger lock_owner before insert or update or delete on public.%I for each row execute function public.lock_research_owner()',t);
 end loop;
end $$;

-- Pin, unpin and reorder are all atomic replacements of a single day's list.
create function public.set_daily_focus(expected_owner uuid, focus_day date, previous_ids uuid[], task_ids uuid[])
returns void language plpgsql security invoker set search_path='' as $$
declare saved uuid[];
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 if focus_day is null or task_ids is null then raise exception 'Missing focus day or task list'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 select coalesce(array_agg(task_id order by position),'{}'::uuid[]) into saved from public.daily_focus where owner_id=expected_owner and day=focus_day;
 if saved is distinct from previous_ids then raise exception 'Focus list changed. Reload and review.'; end if;
 delete from public.daily_focus where owner_id=expected_owner and day=focus_day;
 insert into public.daily_focus(day,task_id,position) select focus_day,id,ord-1 from unnest(task_ids) with ordinality as t(id,ord);
end $$;

alter function public.workspace_snapshot() rename to calendar_snapshot;
create function public.workspace_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
 select public.calendar_snapshot() || jsonb_build_object('version',4,
 'focus',coalesce((select jsonb_agg(to_jsonb(f)-'owner_id' order by day,position) from public.daily_focus f),'[]'),
 'goals',coalesce((select jsonb_agg(to_jsonb(g)-'owner_id' order by week_start,id) from public.weekly_goals g),'[]'));
$$;
alter function public.restore_workspace(uuid,jsonb) rename to restore_calendar_snapshot;
create function public.restore_workspace(expected_owner uuid,backup jsonb) returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 if exists(select from public.weekly_goals) or exists(select from public.daily_focus) then raise exception 'Restore requires an empty workspace'; end if;
 if backup->'version'='4'::jsonb then
  if jsonb_typeof(backup->'goals') is distinct from 'array' or jsonb_typeof(backup->'focus') is distinct from 'array' then raise exception 'Missing planning collections'; end if;
  perform public.restore_calendar_snapshot(expected_owner,jsonb_set(backup,'{version}','3'));
  insert into public.daily_focus(day,position,task_id) select day,position,task_id from jsonb_populate_recordset(null::public.daily_focus,backup->'focus');
  insert into public.weekly_goals(id,week_start,title,project_id,milestone_id,task_id,revision) select id,week_start,title,project_id,milestone_id,task_id,revision from jsonb_populate_recordset(null::public.weekly_goals,backup->'goals');
 else perform public.restore_calendar_snapshot(expected_owner,backup); end if;
end $$;
revoke all on function public.workspace_snapshot(),public.restore_workspace(uuid,jsonb),public.set_daily_focus(uuid,date,uuid[],uuid[]) from public,anon;
grant execute on function public.workspace_snapshot(),public.restore_workspace(uuid,jsonb),public.set_daily_focus(uuid,date,uuid[],uuid[]) to authenticated;
commit;
