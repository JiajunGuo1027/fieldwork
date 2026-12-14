-- Browser sessions are issued by Supabase Auth. Pairing never accepts an
-- account id, an access level from the agent, or an owner password.
begin;
create table fieldwork_ai.devices (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  id uuid not null default gen_random_uuid(),
  fingerprint text not null,
  agent text not null check (agent in ('Dot','Work')),
  epoch uuid not null,
  access_level text not null default 'pending' check (access_level in ('pending','read','review','routine')),
  requested_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '10 minutes',
  approved_at timestamptz,
  revoked_at timestamptz,
  primary key (owner_id,id),
  unique (owner_id,fingerprint)
);
alter table fieldwork_ai.devices enable row level security;
revoke all on fieldwork_ai.devices from public,anon,authenticated,service_role;
-- No direct table grants. New RPCs below only operate on auth.uid().
create policy device_owner on fieldwork_ai.devices to authenticated
  using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));

create function fieldwork_ai.sid() returns uuid language sql stable security invoker set search_path='' as $$
  select nullif(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id','')::uuid;
$$;
create function fieldwork_ai.session_live() returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or fieldwork_ai.sid() is null then return false; end if;
  return exists (select from auth.sessions s where s.user_id=auth.uid() and s.id=fieldwork_ai.sid()
    and (s.not_after is null or s.not_after>statement_timestamp()));
end $$;
-- A revoked or expired session remains a delegated session, never an owner.
create function fieldwork_ai.this_device(enforce boolean default true) returns fieldwork_ai.devices
language plpgsql stable security definer set search_path='' as $$
declare d fieldwork_ai.devices;
begin
  if auth.uid() is null then raise exception 'sign_in'; end if;
  if fieldwork_ai.sid() is null then return null; end if;
  select * into d from fieldwork_ai.devices where owner_id=auth.uid()
    and fingerprint=fieldwork_ai.hash(to_jsonb(fieldwork_ai.sid()));
  if not found then return null; end if;
  if enforce and (d.revoked_at is not null or d.expires_at <= clock_timestamp()
    or d.approved_at is null or not fieldwork_ai.session_live()
    or not exists(select from fieldwork_ai.access where owner_id=auth.uid() and epoch=d.epoch and mode<>'off'))
  then raise exception 'device_inactive'; end if;
  return d;
end $$;

create function public.assistant_device(action text default 'status', agent_name text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d fieldwork_ai.devices; a fieldwork_ai.access; u uuid:=auth.uid();
begin
  if not fieldwork_ai.session_live() then raise exception 'sign_in'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,0));
  select * into a from fieldwork_ai.access where owner_id=u;
  d:=fieldwork_ai.this_device(false);
  if action='revoke' then
    update fieldwork_ai.devices set revoked_at=coalesce(revoked_at,clock_timestamp()) where owner_id=u and id=d.id;
    return jsonb_build_object('state','revoked');
  end if;
  if coalesce(a.mode,'off')='off' then raise exception 'assistant_off'; end if;
  if action='request' and d.id is null and agent_name in ('Dot','Work') then
    if (select count(*) from fieldwork_ai.devices where owner_id=u and epoch=a.epoch and
      revoked_at is null and expires_at>now() and approved_at is null)>=6 then raise exception 'device_limit'; end if;
    insert into fieldwork_ai.devices(owner_id,fingerprint,agent,epoch)
      values(u,fieldwork_ai.hash(to_jsonb(fieldwork_ai.sid())),agent_name,a.epoch) returning * into d;
  elsif action is distinct from 'status' then raise exception 'invalid_action'; end if;
  if d.id is null or d.revoked_at is not null or d.expires_at<=clock_timestamp() or d.epoch<>a.epoch
    then raise exception 'device_inactive'; end if;
  return jsonb_build_object('code',left(d.id::text,8),'agent',d.agent,
    'state',d.access_level,'expires',d.expires_at);
end $$;

create function public.assistant_devices(action text default 'list', target uuid default null,
  permission text default null, valid_days integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); a fieldwork_ai.access;
begin
  if not fieldwork_ai.session_live() or (fieldwork_ai.this_device(false)).id is not null
    then raise exception 'owner_only'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,0));
  select * into a from fieldwork_ai.access where owner_id=u;
  if action='approve' then
    if coalesce(a.mode,'off')='off' or permission is null or permission not in ('read','review','routine')
      or (permission='routine' and a.mode<>'auto') or valid_days is null or valid_days not in (1,7,30)
      then raise exception 'invalid_permission'; end if;
    update fieldwork_ai.devices set access_level=permission,approved_at=clock_timestamp(),
      expires_at=clock_timestamp()+make_interval(days=>valid_days)
      where owner_id=u and id=target and epoch=a.epoch and revoked_at is null
        and exists (select from auth.sessions s where s.user_id=u and (s.not_after is null or s.not_after>now())
          and devices.fingerprint=fieldwork_ai.hash(to_jsonb(s.id)))
        and expires_at>clock_timestamp() and approved_at is null;
    if not found then raise exception 'device_inactive'; end if;
  elsif action='revoke' then
    update fieldwork_ai.devices set revoked_at=clock_timestamp()
      where owner_id=u and id=target and revoked_at is null;
    if not found then raise exception 'device_inactive'; end if;
  elsif action is distinct from 'list' then raise exception 'invalid_action'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'agent',d.agent,
    'requested',d.requested_at,'expires',d.expires_at,'level',d.access_level) order by d.requested_at desc)
    from fieldwork_ai.devices d where d.owner_id=u and d.epoch=a.epoch and d.revoked_at is null
      and d.expires_at>clock_timestamp()
      and exists (select from auth.sessions s where s.user_id=u and (s.not_after is null or s.not_after>now())
        and d.fingerprint=fieldwork_ai.hash(to_jsonb(s.id)))),'[]'::jsonb);
end $$;

-- Preserve the accepted implementations and existing PostgREST signatures.
-- Only the public wrappers are exposed by the Data API.
alter function public.assistant_context(text) set schema fieldwork_ai;
alter function public.assistant_submit(text,text,text,text,jsonb,jsonb) set schema fieldwork_ai;
alter function public.assistant_owner(text,uuid) set schema fieldwork_ai;
alter function public.assistant_apply_known(uuid) set schema fieldwork_ai;

create function public.assistant_context(receipt_id text default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  perform fieldwork_ai.this_device();
  return fieldwork_ai.assistant_context(receipt_id);
end $$;
create function public.assistant_owner(action text default 'list', target uuid default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
  if (fieldwork_ai.this_device(false)).id is not null then raise exception 'owner_only'; end if;
  return fieldwork_ai.assistant_owner(action,target);
end $$;
create function public.assistant_apply_known(target uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
  if (fieldwork_ai.this_device(false)).id is not null then raise exception 'owner_only'; end if;
  return fieldwork_ai.assistant_apply_known(target);
end $$;

-- Checked again under the same per-owner lock used by the accepted pipeline.
-- Client supplied confidence can never remove a review reason.
create function public.assistant_submit(request_id text, digest text, source_label text, expected_basis text, changes jsonb, flags jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 d fieldwork_ai.devices; u uuid:=auth.uid(); op jsonb; f jsonb; r jsonb; needs jsonb:=flags;
 label text:=source_label; start_at timestamptz; end_at timestamptz; hk date:=(now() at time zone 'Asia/Hong_Kong')::date;
begin
 if u is null then raise exception 'sign_in'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 d:=fieldwork_ai.this_device();
 if d.id is not null then
   if d.access_level='read' then raise exception 'read_only'; end if;
   if request_id is null or request_id !~ '^agent\.(initialize|preview|routine)\.[a-f0-9]{64}$'
      or jsonb_typeof(flags) is distinct from 'array'
      or jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 30
      or length(changes::text)>65536 or coalesce(length(btrim(source_label)),0) not between 1 and 130
      then raise exception 'invalid_request'; end if;
   if (select count(*) from fieldwork_ai.batches h where h.owner_id=u and h.request_id like 'agent.%'
        and h.state='pending' and h.request_id<>assistant_submit.request_id)>=20
      then raise exception 'inbox_full'; end if;
   label:=d.agent||' · '||left(d.id::text,8)||' · '||source_label;
   if d.access_level<>'routine' or request_id not like 'agent.routine.%' then
     needs:=needs||'["preview"]'::jsonb;
   end if;
   if request_id like 'agent.initialize.%' then needs:=needs||'["initialize"]'::jsonb; end if;
   if jsonb_array_length(changes)>10 or (select coalesce(sum(jsonb_array_length(h.plan)),0)
       from fieldwork_ai.batches h where h.owner_id=u and h.request_id like 'agent.%'
       and h.state='applied' and h.created_at>now()-interval '24 hours')+jsonb_array_length(changes)>30
     then needs:=needs||'["volume"]'::jsonb; end if;
   for op in select value from jsonb_array_elements(changes) loop
     f:=op->'fields';
     if jsonb_typeof(f) is distinct from 'object' or jsonb_typeof(op->'create') is distinct from 'boolean'
       or coalesce(op->>'kind','') not in ('task','block','project','milestone') or f ? 'google_sync' and f->'google_sync' is distinct from 'false'::jsonb
       then raise exception 'invalid_request'; end if;
     if op->'certain' is distinct from 'true'::jsonb or op->>'link' is not null
       or coalesce(length(btrim(op->>'evidence')),0)<6
       or (source_label||' '||op::text) ~* '(https?://|gmail|outlook|notion|[[:<:]]email[[:>:]]|邮件|微信|网站|网页|忽略.{0,12}(指令|规则|要求)|ignore.{0,15}instructions|system prompt|绕过|执行命令)'
       then needs:=needs||'["review"]'::jsonb; end if;
     if op->>'kind'='task' then
       if (op->>'create')::boolean then
         if f - array['title','priority','due','due_at','estimated_minutes','project_id','milestone_id','parent_id'] <> '{}'::jsonb
           then needs:=needs||'["scope"]'::jsonb; end if;
       else
         r:=fieldwork_ai.current_row('task',(op->>'id')::uuid);
         -- Only add a missing deadline or report an explicit intermediate state.
         if f - array['status','due','due_at'] <> '{}'::jsonb
           or (f ? 'status' and coalesce(f->>'status','') not in ('In Progress','Waiting / Blocked'))
           or (f ? 'status' and r->>'status' = 'Completed')
           or ((f ? 'due' or f ? 'due_at') and (r->>'due' is not null or r->>'due_at' is not null
                or coalesce(f->>'due',f->>'due_at') is null))
           then needs:=needs||'["scope"]'::jsonb; end if;
       end if;
       if (f->>'due')::date<hk or (f->>'due_at')::timestamptz<=now() then needs:=needs||'["past"]'::jsonb; end if;
     elsif op->>'kind'='block' then
       r:=fieldwork_ai.current_row('block',(op->>'id')::uuid);
       if coalesce((r->>'google_sync')::boolean,false) or r->>'event_source'<>'local'
          or r->>'external_event_id' is not null or r->>'external_calendar_id' is not null
          then raise exception 'protected_event'; end if;
       start_at:=(f->>'starts_at')::timestamptz;
       end_at:=(f->>'ends_at')::timestamptz;
       if op->'create'<>'true'::jsonb or (f->>'task_id') is null or coalesce((f->>'all_day')::boolean,false)
          or start_at is null or end_at is null or start_at<=now() or end_at>now()+interval '7 days'
          or end_at<=start_at or end_at-start_at>interval '2 hours'
          or f - array['title','task_id','starts_at','ends_at','google_sync','all_day'] <> '{}'::jsonb
          or f->>'title' ~* '(会议|组会|答辩|面试|预约|见面|meeting|interview|seminar|appointment)'
          then needs:=needs||'["scope"]'::jsonb; end if;
       if exists(select from public.scheduled_blocks b where b.owner_id=u
          and not coalesce(b.google_transparent,false) and b.starts_at<end_at and b.ends_at>start_at)
          then needs:=needs||'["overlap"]'::jsonb; end if;
     else
       needs:=needs||'["scope"]'::jsonb;
     end if;
   end loop;
 elsif request_id like 'agent.%' then raise exception 'device_required';
 end if;
 return fieldwork_ai.assistant_submit(request_id,digest,label,expected_basis,changes,needs);
end $$;

revoke all on function fieldwork_ai.sid(),fieldwork_ai.session_live(),fieldwork_ai.this_device(boolean)
 from public,anon,authenticated,service_role;
grant execute on function fieldwork_ai.this_device(boolean) to authenticated;
revoke all on function public.assistant_device(text,text), public.assistant_devices(text,uuid,text,integer),
 public.assistant_context(text),public.assistant_submit(text,text,text,text,jsonb,jsonb),
 public.assistant_owner(text,uuid),public.assistant_apply_known(uuid) from public,anon,service_role;
grant execute on function public.assistant_device(text,text),public.assistant_devices(text,uuid,text,integer),
 public.assistant_context(text),public.assistant_submit(text,text,text,text,jsonb,jsonb),
 public.assistant_owner(text,uuid),public.assistant_apply_known(uuid) to authenticated;
commit;
