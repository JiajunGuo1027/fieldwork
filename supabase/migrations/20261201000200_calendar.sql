begin;
create table public.calendar_categories (
 owner_id uuid not null default auth.uid() references auth.users on delete cascade,
 id uuid not null default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 80),
 color text not null check(color ~ '^#[0-9a-fA-F]{6}$'), primary key(owner_id,id), unique(owner_id,name)
);
create table public.calendar_settings (
 owner_id uuid primary key default auth.uid() references auth.users on delete cascade,
 work_start integer not null default 540 check(work_start between 0 and 1439),
 work_end integer not null default 1080 check(work_end between 1 and 1440 and work_end>work_start),
 show_weekends boolean not null default true
);
alter table public.scheduled_blocks
 add description text not null default '', add notes text not null default '',
 add color text check(color ~ '^#[0-9a-fA-F]{6}$'), add category_id uuid,
 add foreign key(owner_id,category_id) references public.calendar_categories,
 add event_source text not null default 'local', add external_calendar_id text, add external_event_id text,
 add sync_status text not null default 'local', add last_synced_at timestamptz, add external_revision text,
 add conflict_resolution text, add revision uuid not null default gen_random_uuid();
create unique index scheduled_external_identity on public.scheduled_blocks(owner_id,event_source,external_calendar_id,external_event_id)
 where external_calendar_id is not null and external_event_id is not null;
-- Exceptions inherit the series' task and integration identity. Index zero is the first occurrence.
create table public.calendar_exceptions (
 owner_id uuid not null default auth.uid(), block_id uuid not null, ordinal integer not null check(ordinal>=0),
 cancelled boolean not null default false, title text not null check(length(trim(title)) between 1 and 160),
 starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at),
 all_day boolean not null, description text not null, notes text not null, location text not null,
 category text not null, category_id uuid, color text check(color ~ '^#[0-9a-fA-F]{6}$'),
 reminder_minutes integer check(reminder_minutes>=0),
 primary key(owner_id,block_id,ordinal), foreign key(owner_id,block_id) references public.scheduled_blocks on delete cascade,
 foreign key(owner_id,category_id) references public.calendar_categories
);
do $$ declare t text; begin
 foreach t in array array['calendar_categories','calendar_settings','calendar_exceptions'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy own_rows on public.%I to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()))',t);
 end loop;
end $$;

do $$declare t text; begin
 foreach t in array array['scheduled_blocks','calendar_categories','calendar_settings','calendar_exceptions'] loop
  execute format('create trigger lock_calendar_owner before insert or update or delete on public.%I for each row execute function public.lock_research_owner()',t);
 end loop;
end $$;

create function public.calendar_revision() returns trigger language plpgsql set search_path='' as $$
begin new.revision=gen_random_uuid(); return new; end $$;
create trigger calendar_revision before update on public.scheduled_blocks for each row execute function public.calendar_revision();

create function public.change_calendar_event(expected_owner uuid, item jsonb, previous_revision uuid, occurrence integer, remove_event boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare b public.scheduled_blocks; stored public.scheduled_blocks;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 select * into b from jsonb_populate_record(null::public.scheduled_blocks,item);
 if not remove_event and b.all_day and ((b.starts_at at time zone 'Asia/Hong_Kong')::time <> '00:00' or (b.ends_at at time zone 'Asia/Hong_Kong')::time <> '00:00') then raise exception 'All-day dates require Hong Kong midnight boundaries'; end if;
 if previous_revision is null then
  if remove_event or occurrence is not null then raise exception 'Missing series revision'; end if;
  insert into public.scheduled_blocks(id,task_id,title,starts_at,ends_at,all_day,description,notes,location,category,category_id,color,recurrence_rule,reminder_minutes)
   values(b.id,b.task_id,b.title,b.starts_at,b.ends_at,b.all_day,b.description,b.notes,b.location,b.category,b.category_id,b.color,b.recurrence_rule,b.reminder_minutes);
  return;
 end if;
 select * into strict stored from public.scheduled_blocks where owner_id=expected_owner and id=b.id for update;
 if stored.revision<>previous_revision then raise exception 'Calendar event changed. Reload and review.'; end if;
 if occurrence is not null then
  if stored.recurrence_rule is null then raise exception 'No recurring series'; end if;
  insert into public.calendar_exceptions as e (block_id,ordinal,cancelled,title,starts_at,ends_at,all_day,description,notes,location,category,category_id,color,reminder_minutes)
   values(b.id,occurrence,remove_event,b.title,b.starts_at,b.ends_at,b.all_day,b.description,b.notes,b.location,b.category,b.category_id,b.color,b.reminder_minutes)
   on conflict(owner_id,block_id,ordinal) do update set cancelled=excluded.cancelled,title=excluded.title,starts_at=excluded.starts_at,ends_at=excluded.ends_at,
   all_day=excluded.all_day,description=excluded.description,notes=excluded.notes,location=excluded.location,category=excluded.category,category_id=excluded.category_id,color=excluded.color,reminder_minutes=excluded.reminder_minutes;
  update public.scheduled_blocks set revision=default where owner_id=expected_owner and id=b.id;
 elsif remove_event then
  delete from public.scheduled_blocks where owner_id=expected_owner and id=b.id;
 else
  update public.scheduled_blocks set task_id=b.task_id,title=b.title,starts_at=b.starts_at,ends_at=b.ends_at,all_day=b.all_day,description=b.description,
   notes=b.notes,location=b.location,category=b.category,category_id=b.category_id,color=b.color,recurrence_rule=b.recurrence_rule,reminder_minutes=b.reminder_minutes
   where owner_id=expected_owner and id=b.id;
 end if;
end $$;

alter function public.workspace_snapshot() rename to research_snapshot;
create function public.workspace_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
 select public.research_snapshot() || jsonb_build_object('version',3,
 'categories',coalesce((select jsonb_agg(to_jsonb(c)-'owner_id' order by c.name,c.id) from public.calendar_categories c),'[]'),
 'exceptions',coalesce((select jsonb_agg(to_jsonb(e)-'owner_id' order by e.block_id,e.ordinal) from public.calendar_exceptions e),'[]'),
 'calendar',coalesce((select to_jsonb(s)-'owner_id' from public.calendar_settings s),'{"work_start":540,"work_end":1080,"show_weekends":true}'));
$$;
alter function public.restore_workspace(uuid,jsonb) rename to restore_research_snapshot;
create function public.restore_workspace(expected_owner uuid,backup jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare version jsonb=backup->'version'; data jsonb=backup; row_data jsonb;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 if exists(select from public.calendar_categories) then raise exception 'Restore requires an empty workspace'; end if;
 if version='1'::jsonb then perform public.restore_workspace_v1(expected_owner,data);
 elsif version in ('2'::jsonb,'3'::jsonb) then
  if version='2'::jsonb then
   if jsonb_typeof(data->'blocks') is distinct from 'array' then raise exception 'Missing collection blocks'; end if;
   data=jsonb_set(data,'{blocks}',coalesce((select jsonb_agg(value || jsonb_build_object('description','','notes','','revision',gen_random_uuid(),'event_source','local','sync_status','local')) from jsonb_array_elements(data->'blocks')),'[]'));
  else
   if jsonb_typeof(data->'categories') is distinct from 'array' or jsonb_typeof(data->'exceptions') is distinct from 'array' then raise exception 'Missing calendar collections'; end if;
   insert into public.calendar_categories(id,name,color) select id,name,color from jsonb_populate_recordset(null::public.calendar_categories,data->'categories');
  end if;
  perform public.restore_research_snapshot(expected_owner,jsonb_set(data,'{version}','2'));
  if version='3'::jsonb then
   insert into public.calendar_exceptions(block_id,ordinal,cancelled,title,starts_at,ends_at,all_day,description,notes,location,category,category_id,color,reminder_minutes)
    select block_id,ordinal,cancelled,title,starts_at,ends_at,all_day,description,notes,location,category,category_id,color,reminder_minutes from jsonb_populate_recordset(null::public.calendar_exceptions,data->'exceptions');
  end if;
 else raise exception 'Unsupported backup version'; end if;
 row_data=case when version='3'::jsonb then data->'calendar' else '{"work_start":540,"work_end":1080,"show_weekends":true}'::jsonb end;
 insert into public.calendar_settings(work_start,work_end,show_weekends) values((row_data->>'work_start')::int,(row_data->>'work_end')::int,(row_data->>'show_weekends')::boolean)
 on conflict(owner_id) do update set work_start=excluded.work_start,work_end=excluded.work_end,show_weekends=excluded.show_weekends;
end $$;
revoke all on function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean),public.workspace_snapshot(),public.restore_workspace(uuid,jsonb) from public,anon;
grant execute on function public.change_calendar_event(uuid,jsonb,uuid,integer,boolean),public.workspace_snapshot(),public.restore_workspace(uuid,jsonb) to authenticated;
commit;
