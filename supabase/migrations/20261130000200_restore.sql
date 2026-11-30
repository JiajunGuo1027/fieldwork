begin;
-- Additive restore into an empty workspace. Ownership always comes from the session.
create function public.restore_workspace(expected_owner uuid, backup jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare item jsonb; collection text; pref jsonb;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 if (backup->'version') is distinct from '1'::jsonb then raise exception 'Unsupported backup version'; end if;
 foreach collection in array array['projects','tasks','blocks','suggestions'] loop
  if jsonb_typeof(backup->collection) is distinct from 'array' then raise exception 'Missing collection %',collection; end if;
 end loop;
 if exists(select from public.tasks) or exists(select from public.projects) or exists(select from public.scheduled_blocks) or exists(select from public.suggestions) then raise exception 'Restore requires an empty workspace'; end if;
 for item in select value from jsonb_array_elements(backup->'projects') loop
  insert into public.projects(id,title,objective,created_at) values((item->>'id')::uuid,item->>'title',coalesce(item->>'objective',''),(item->>'created_at')::timestamptz);
 end loop;
 for item in select value from jsonb_array_elements(backup->'tasks') loop
  insert into public.tasks(id,project_id,title,priority,status,due,source,created_at,updated_at)
  values((item->>'id')::uuid,(item->>'project_id')::uuid,item->>'title',item->>'priority',item->>'status',(item->>'due')::date,item->>'source',(item->>'created_at')::timestamptz,(item->>'updated_at')::timestamptz);
 end loop;
 for item in select value from jsonb_array_elements(backup->'blocks') loop
  insert into public.scheduled_blocks(id,task_id,title,starts_at,ends_at,timezone,category,location,all_day,recurrence_rule,reminder_minutes)
  values((item->>'id')::uuid,(item->>'task_id')::uuid,item->>'title',(item->>'starts_at')::timestamptz,(item->>'ends_at')::timestamptz,item->>'timezone',item->>'category',item->>'location',(item->>'all_day')::boolean,item->>'recurrence_rule',(item->>'reminder_minutes')::integer);
 end loop;
 for item in select value from jsonb_array_elements(backup->'suggestions') loop
  insert into public.suggestions(id,title,source,sender,evidence,source_key,due,project_id,priority,state,task_id)
  values((item->>'id')::uuid,item->>'title',item->>'source',item->>'sender',item->>'evidence',item->>'source_key',(item->>'due')::date,(item->>'project_id')::uuid,item->>'priority',item->>'state',(item->>'task_id')::uuid);
 end loop;
 pref=backup->'preferences';
 insert into public.preferences(owner_id,theme,locale) values(expected_owner,pref->>'theme',pref->>'locale')
 on conflict(owner_id) do update set theme=excluded.theme,locale=excluded.locale;
end $$;
revoke all on function public.review_suggestion(uuid,uuid,boolean),public.workspace_snapshot(),public.restore_workspace(uuid,jsonb) from public,anon;
grant execute on function public.review_suggestion(uuid,uuid,boolean),public.workspace_snapshot(),public.restore_workspace(uuid,jsonb) to authenticated;
commit;
