-- Local assistant: PostgREST runs as the signed-in owner, never as service_role.
begin;
create schema fieldwork_ai;
revoke all on schema fieldwork_ai from public, anon, authenticated, service_role;
grant usage on schema fieldwork_ai to authenticated;

create table fieldwork_ai.access (
 owner_id uuid primary key default auth.uid() references auth.users on delete cascade,
 mode text not null check(mode in ('off','review','auto')), epoch uuid not null default gen_random_uuid()
);
create table fieldwork_ai.batches (
 owner_id uuid not null default auth.uid() references auth.users on delete cascade,
 id uuid not null default gen_random_uuid(), request_id text not null, digest text not null,
 source text not null, basis text not null, reasons jsonb not null, plan jsonb not null,
 state text not null check(state in ('pending','applied','dismissed','undone')),
 created_at timestamptz not null default now(), decided_at timestamptz, undone_at timestamptz,
 primary key(owner_id,id), unique(owner_id,request_id)
);
create index assistant_recent on fieldwork_ai.batches(owner_id,created_at desc);
create table fieldwork_ai.entries (
 owner_id uuid not null default auth.uid(), batch_id uuid not null, seq integer not null,
 kind text not null, record_id uuid not null, source_key text not null,
 original jsonb, after_hash text not null,
 primary key(owner_id,batch_id,seq), foreign key(owner_id,batch_id) references fieldwork_ai.batches on delete cascade
);
create index assistant_origin on fieldwork_ai.entries(owner_id,kind,record_id);
do $$declare k text; begin
 foreach k in array array['access','batches','entries'] loop
  execute format('alter table fieldwork_ai.%I enable row level security',k);
  execute format('revoke all on fieldwork_ai.%I from public, anon, authenticated, service_role',k);
  execute format('grant select, insert on fieldwork_ai.%I to authenticated',k);
  execute format('create policy own on fieldwork_ai.%I to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()))',k);
 end loop;
end $$;
grant update(mode,epoch) on fieldwork_ai.access to authenticated;
grant update(state,decided_at,undone_at) on fieldwork_ai.batches to authenticated;

create function fieldwork_ai.hash(v jsonb) returns text language sql immutable strict set search_path='' as $$
 select encode(sha256(convert_to(v::text,'UTF8')),'hex');
$$;
-- No grant details, titles, calendar IDs, notes or account identifiers in this projection.
create function fieldwork_ai.busy() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'busy',coalesce((select jsonb_agg(jsonb_build_object('start',e.details->'start','end',e.details->'end','allDay',e.details->'allDay') order by e.calendar_id,e.event_id)
 from fieldwork_google.events e join fieldwork_google.calendars c using(owner_id,calendar_id)
 where e.owner_id=auth.uid() and c.busy and not coalesce((c.details->>'availabilityOnly')::boolean,false)
 and not coalesce((e.details->>'transparent')::boolean,false)
 and not exists(select from fieldwork_google.sync_targets t where t.owner_id=e.owner_id and t.calendar_id=e.calendar_id)
 and not exists(select from fieldwork_google.event_maps m join public.scheduled_blocks b on b.owner_id=m.owner_id and b.id=m.block_id
 where m.owner_id=e.owner_id and m.ical_uid=e.details->>'iCalUID')),'[]'),
 'protected',coalesce((select jsonb_agg(m.block_id order by m.block_id) from fieldwork_google.event_maps m where m.owner_id=auth.uid() and (m.source='google' or m.state<>'synced')),'[]'),
 'available',exists(select from fieldwork_google.sync_targets t where t.owner_id=auth.uid() and t.enabled and not t.review_required),
 'cachedAt',(select c.last_sync from fieldwork_google.connections c where c.owner_id=auth.uid())
 );
$$;
create function fieldwork_ai.current_row(k text, rid uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v jsonb;
begin
 case k
  when 'project' then select to_jsonb(x)-'owner_id' into v from public.projects x where x.owner_id=auth.uid() and x.id=rid;
  when 'milestone' then select to_jsonb(x)-'owner_id' into v from public.milestones x where x.owner_id=auth.uid() and x.id=rid;
  when 'task' then select to_jsonb(x)-'owner_id' into v from public.tasks x where x.owner_id=auth.uid() and x.id=rid;
  when 'block' then select to_jsonb(x)-'owner_id' into v from public.scheduled_blocks x where x.owner_id=auth.uid() and x.id=rid;
  else raise exception 'unsupported_kind';
 end case;
 return v;
end $$;
create function public.assistant_context(receipt_id text default null) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare w jsonb; g jsonb; a fieldwork_ai.access;
begin
 select * into a from fieldwork_ai.access where owner_id=auth.uid();
 if coalesce(a.mode,'off')='off' then raise exception 'assistant_off'; end if;
 w:=public.workspace_snapshot(); g:=fieldwork_ai.busy();
 return jsonb_build_object('workspace',w,'agenda',g,'mode',a.mode,
   'receipt',(select jsonb_build_object('batch',h.id,'state',h.state,'reasons',h.reasons,'digest',h.digest,'plan',h.plan) from fieldwork_ai.batches h where h.owner_id=auth.uid() and h.request_id=receipt_id),
   'basis',fieldwork_ai.hash(jsonb_build_array(a.epoch,w-'preferences'-'suggestions'-'goals'-'focus',g-'cachedAt')),
   'versions',(select coalesce(jsonb_object_agg(k||':'||(rowdata->>'id'),fieldwork_ai.hash(rowdata)),'{}')
     from (values ('project','projects'),('milestone','milestones'),('task','tasks'),('block','blocks')) as sets(k,collection)
     cross join lateral jsonb_array_elements(w->collection) as r(rowdata)));
end $$;

-- Apply a narrow patch to a fresh, locked row. Preserve private fields and prerequisite edges.
create function fieldwork_ai.edit(k text, rid uuid, prior jsonb, patch jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); v jsonb; deps uuid[]; cols text[];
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

create function fieldwork_ai.apply_batch(b fieldwork_ai.batches) returns void language plpgsql security invoker set search_path='' as $$
declare op jsonb; n integer:=0; k text; rid uuid; oldrow jsonb; post jsonb; oldvalues jsonb;
begin
 if b.state<>'pending' or b.owner_id is distinct from auth.uid() or b.basis is distinct from (public.assistant_context()->>'basis') then raise exception 'stale_preview'; end if;
 for op in select value from jsonb_array_elements(b.plan) loop
  k:=op->>'kind'; rid:=(op->>'id')::uuid; n:=n+1;
  oldrow:=fieldwork_ai.current_row(k,rid);
  if (oldrow is null) is distinct from (op->>'create')::boolean or fieldwork_ai.hash(oldrow) is distinct from (op->>'version') then raise exception 'stale_record'; end if;
  if oldrow is null and exists(select from fieldwork_ai.entries e where e.owner_id=b.owner_id and e.kind=k and e.source_key=op->>'key' and e.original is null) then raise exception 'source_already_imported'; end if;
  select jsonb_object_agg(f,oldrow->f) into oldvalues from jsonb_object_keys(op->'fields') as x(f);
  perform fieldwork_ai.edit(k,rid,oldrow,op->'fields');
  post:=fieldwork_ai.current_row(k,rid);
  if post is null then raise exception 'write_failed'; end if;
  insert into fieldwork_ai.entries(batch_id,seq,kind,record_id,source_key,original,after_hash)
   values(b.id,n,k,rid,op->>'key',case when oldrow is not null then oldvalues end,fieldwork_ai.hash(post));
 end loop;
 update fieldwork_ai.batches set state='applied',decided_at=clock_timestamp() where id=b.id and owner_id=b.owner_id;
end $$;
-- Only the owner UI calls this inverse. Fail the whole undo if a row or relationship changed.
create function fieldwork_ai.undo_batch(b fieldwork_ai.batches) returns void language plpgsql security invoker set search_path='' as $$
declare e fieldwork_ai.entries; v jsonb; u uuid:=auth.uid(); r uuid;
begin
 if b.state<>'applied' or b.owner_id is distinct from u then raise exception 'not_applied'; end if;
 for e in select * from fieldwork_ai.entries where owner_id=u and batch_id=b.id order by seq desc loop
  r:=e.record_id; v:=fieldwork_ai.current_row(e.kind,r);
  if fieldwork_ai.hash(v) is distinct from e.after_hash then raise exception 'undo_changed'; end if;
  if e.kind='block' and ((fieldwork_ai.busy()->'protected') ? r::text or exists(select from public.calendar_exceptions where owner_id=u and block_id=r)) then raise exception 'protected_event'; end if;
  if e.original is null and exists(select from public.weekly_goals where owner_id=u and
    ((e.kind='task' and task_id=r) or (e.kind='project' and project_id=r) or (e.kind='milestone' and milestone_id=r)))
  then raise exception 'undo_referenced'; end if;
  if e.original is not null then
    perform fieldwork_ai.edit(e.kind,r,v,e.original);
  elsif e.kind='block' then
    perform public.change_calendar_event(u,v,(v->>'revision')::uuid,null,true);
  elsif e.kind='task' then
    if exists(select from public.task_dependencies where owner_id=u and (task_id=r or requires_id=r))
       or exists(select from public.daily_focus where owner_id=u and task_id=r)
       or exists(select from public.tasks where owner_id=u and parent_id=r) then raise exception 'undo_referenced'; end if;
    delete from public.tasks where owner_id=u and id=r;
  else
    perform public.change_research_header(u,e.kind||'s',v,null);
  end if;
 end loop;
 update fieldwork_ai.batches set state='undone',undone_at=clock_timestamp() where id=b.id and owner_id=u;
end $$;

create function public.assistant_submit(request_id text, digest text, source_label text, expected_basis text, changes jsonb, flags jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); a fieldwork_ai.access; b fieldwork_ai.batches; op jsonb; oldrow jsonb; k text; rid uuid; needs jsonb:=flags; patch jsonb;
begin
 if u is null then raise exception 'sign_in'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into a from fieldwork_ai.access where owner_id=u;
 if coalesce(a.mode,'off')='off' then raise exception 'assistant_off'; end if;
 select * into b from fieldwork_ai.batches x where x.owner_id=u and x.request_id=assistant_submit.request_id;
 if found then
   if b.digest is distinct from digest then raise exception 'request_reused'; end if;
   return jsonb_build_object('batch',b.id,'state',b.state,'replayed',true,'reasons',b.reasons);
 end if;
 if request_id!~'^[a-zA-Z0-9_.:-]{4,90}$' or digest!~'^[0-9a-f]{64}$' or length(source_label) not between 1 and 160
  or jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 30
  or jsonb_typeof(flags) is distinct from 'array' or length(changes::text)>65536 then raise exception 'invalid_request'; end if;
 if (public.assistant_context()->>'basis') is distinct from expected_basis then raise exception 'stale_preview'; end if;
 if a.mode='review' then needs:=needs||'["review_mode"]'::jsonb; end if;
 for op in select value from jsonb_array_elements(changes) loop
   k:=op->>'kind'; rid:=(op->>'id')::uuid; patch:=op->'fields';
   oldrow:=fieldwork_ai.current_row(k,rid);
   if (oldrow is null) is distinct from (op->>'create')::boolean or fieldwork_ai.hash(oldrow) is distinct from (op->>'version') then raise exception 'stale_record'; end if;
   if oldrow is null and exists(select from fieldwork_ai.batches h cross join lateral jsonb_array_elements(h.plan) item
      where h.owner_id=u and h.state='pending' and item->>'kind'=k and item->>'key'=op->>'key' and item->>'create'='true') then raise exception 'pending_source'; end if;
   if coalesce(length(btrim(op->>'evidence')),0) not between 1 and 240 or coalesce(op->>'key','')!~'^[a-zA-Z0-9_.:-]{1,90}$' then raise exception 'missing_source'; end if;
   if (op->>'certain') is distinct from 'true' then needs:=needs||'["uncertain"]'::jsonb; end if;
   if oldrow is not null and not exists(
     select from fieldwork_ai.entries e join fieldwork_ai.batches h on h.owner_id=e.owner_id and h.id=e.batch_id
       where e.owner_id=u and e.kind=k and e.record_id=rid and h.state='applied' and e.after_hash=fieldwork_ai.hash(oldrow)
       and exists(select from fieldwork_ai.entries origin where origin.owner_id=u and origin.kind=k and origin.record_id=rid and origin.original is null))
   then needs:=needs||'["manual"]'::jsonb; end if;
   if k='block' then
     if coalesce((patch->>'google_sync')::boolean,(oldrow->>'google_sync')::boolean,false) then needs:=needs||'["google"]'::jsonb; end if;
     if oldrow is not null and (abs(extract(epoch from ((patch->>'starts_at')::timestamptz-(oldrow->>'starts_at')::timestamptz)))>1800
       or abs(extract(epoch from ((patch->>'ends_at')::timestamptz-(oldrow->>'ends_at')::timestamptz)))>1800)
     then needs:=needs||'["reschedule"]'::jsonb; end if;
   end if;
 end loop;
 select coalesce(jsonb_agg(distinct value),'[]') into needs from jsonb_array_elements(needs);
 insert into fieldwork_ai.batches(request_id,digest,source,basis,plan,reasons,state)
 values(request_id,digest,source_label,expected_basis,changes,needs,'pending') returning * into b;
 if needs='[]' then
    perform fieldwork_ai.apply_batch(b);
    b.state:='applied';
 end if;
 return jsonb_build_object('batch',b.id,'state',b.state,'reasons',needs,'replayed',false);
end $$;

-- Owner controls are deliberately absent from the desktop tool protocol.
create function public.assistant_owner(action text default 'list', target uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); b fieldwork_ai.batches; m text;
begin
 if u is null then raise exception 'sign_in'; end if;
 if action<>'list' then
  perform pg_advisory_xact_lock(hashtextextended(u::text,0));
  if action in ('off','review','auto') then
    insert into fieldwork_ai.access(mode) values(action)
       on conflict(owner_id) do update set mode=excluded.mode,epoch=gen_random_uuid();
    update fieldwork_ai.batches set state='dismissed',decided_at=clock_timestamp() where owner_id=u and state='pending';
  else
   select * into strict b from fieldwork_ai.batches where owner_id=u and id=target for update;
   if action='approve' then perform fieldwork_ai.apply_batch(b);
   elsif action='dismiss' and b.state='pending' then
     update fieldwork_ai.batches set state='dismissed',decided_at=clock_timestamp() where owner_id=u and id=target;
   elsif action='undo' then perform fieldwork_ai.undo_batch(b);
   else raise exception 'invalid_action'; end if;
  end if;
 end if;
 select mode into m from fieldwork_ai.access where owner_id=u;
 return jsonb_build_object('mode',coalesce(m,'off'),'batches',coalesce((select jsonb_agg(to_jsonb(x) order by (x.state='pending') desc,x.created_at desc)
   from (select id,source,plan,reasons,state,created_at,decided_at,undone_at from fieldwork_ai.batches where owner_id=u order by (state='pending') desc,created_at desc limit 60) x),'[]'));
end $$;
revoke all on all functions in schema fieldwork_ai from public,anon,authenticated,service_role;
grant execute on all functions in schema fieldwork_ai to authenticated;
revoke all on function public.assistant_context(text),public.assistant_submit(text,text,text,text,jsonb,jsonb),public.assistant_owner(text,uuid) from public,anon,service_role;
grant execute on function public.assistant_context(text),public.assistant_submit(text,text,text,text,jsonb,jsonb),public.assistant_owner(text,uuid) to authenticated;
commit;
