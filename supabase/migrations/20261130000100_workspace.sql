-- The CLI records this migration once per database. All tables start empty.
begin;
create table public.projects (
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 id uuid not null default gen_random_uuid(), title text not null check (length(trim(title)) between 1 and 160),
 objective text not null default '', created_at timestamptz not null default now(),
 primary key(owner_id,id), unique(owner_id,title)
);
create table public.tasks (
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 id uuid not null default gen_random_uuid(), project_id uuid,
 title text not null check (length(trim(title)) between 1 and 160),
 priority text not null default 'P2' check(priority in ('P0','P1','P2','P3')),
 status text not null default 'Not Started' check(status in ('Not Started','In Progress','Waiting / Blocked','Completed')),
 due date, source text not null default 'Manual' check(source in ('Manual','Gmail','Outlook','AI')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 primary key(owner_id,id), foreign key(owner_id,project_id) references public.projects(owner_id,id)
);
create index tasks_owner_deadline on public.tasks(owner_id,status,due);
create table public.scheduled_blocks (
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 id uuid not null default gen_random_uuid(), task_id uuid, title text not null check(length(trim(title)) between 1 and 160),
 starts_at timestamptz not null, ends_at timestamptz not null check(ends_at > starts_at),
 timezone text not null default 'Asia/Hong_Kong', category text not null default 'Research',
 location text not null default '', all_day boolean not null default false,
 recurrence_rule text, reminder_minutes integer check(reminder_minutes >= 0),
 primary key(owner_id,id), foreign key(owner_id,task_id) references public.tasks(owner_id,id)
);
create index scheduled_owner_start on public.scheduled_blocks(owner_id,starts_at);
create table public.suggestions (
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 id uuid not null default gen_random_uuid(), title text not null check(length(trim(title)) between 1 and 160),
 source text not null check(source in ('Gmail','Outlook','AI','Manual')), sender text not null default '',
 evidence text not null default '', source_key text not null, due date, project_id uuid,
 priority text not null default 'P2' check(priority in ('P0','P1','P2','P3')),
 state text not null default 'pending' check(state in ('pending','accepted','dismissed')),
 task_id uuid, primary key(owner_id,id), unique(owner_id,source,source_key),
 foreign key(owner_id,project_id) references public.projects(owner_id,id),
 foreign key(owner_id,task_id) references public.tasks(owner_id,id),
 check ((state='accepted') = (task_id is not null))
);
create table public.preferences (
 owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 theme text not null default 'light' check(theme in ('light','dark')),
 locale text not null default 'en' check(locale in ('en','zh'))
);
do $$
declare tbl text;
begin
 foreach tbl in array array['projects','tasks','scheduled_blocks','suggestions','preferences'] loop
  execute format('alter table public.%I enable row level security',tbl);
  execute format('revoke all on public.%I from public, anon, authenticated',tbl);
  execute format('grant select,insert,update,delete on public.%I to authenticated',tbl);
  execute format('create policy own_rows on public.%I to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()))',tbl);
 end loop;
end $$;
create function public.task_timestamp() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=clock_timestamp(); return new; end $$;
create trigger stamp_task before update on public.tasks for each row execute function public.task_timestamp();

-- Invoker rights apply RLS to every query, including every branch of the snapshot.
create function public.workspace_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('version',1,
 'projects',coalesce((select jsonb_agg(to_jsonb(p)-'owner_id' order by p.created_at,p.id) from public.projects p),'[]'),
 'tasks',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id' order by t.created_at,t.id) from public.tasks t),'[]'),
 'blocks',coalesce((select jsonb_agg(to_jsonb(b)-'owner_id' order by b.starts_at,b.id) from public.scheduled_blocks b),'[]'),
 'suggestions',coalesce((select jsonb_agg(to_jsonb(s)-'owner_id' order by s.id) from public.suggestions s),'[]'),
 'preferences',coalesce((select to_jsonb(p)-'owner_id' from public.preferences p),'{"theme":"light","locale":"en"}'));
$$;
create function public.review_suggestion(expected_owner uuid, suggestion_id uuid, accept boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare s public.suggestions; linked uuid;
begin
 if auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 select * into strict s from public.suggestions where owner_id=expected_owner and id=suggestion_id for update;
 if s.state <> 'pending' then return; end if;
 if accept then
  insert into public.tasks(owner_id,title,project_id,priority,due,source)
  values(expected_owner,s.title,s.project_id,s.priority,s.due,s.source) returning id into linked;
 end if;
 update public.suggestions set state=case when accept then 'accepted' else 'dismissed' end,task_id=linked
 where owner_id=expected_owner and id=suggestion_id;
end $$;
commit;
