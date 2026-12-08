-- Restore optional calendar fields on the initial insert. A subsequent UPDATE
-- would manufacture a new revision for a record that was just restored.
create function fieldwork_google.restore_calendar_fields() returns trigger language plpgsql set search_path='' as $$
declare raw text:=current_setting('fieldwork.restore_calendar',true); data jsonb; entry jsonb;
begin
  if coalesce(raw,'')='' then return new; end if;
  data:=raw::jsonb;
  if data->>'owner' is distinct from new.owner_id::text then return new; end if;
  if tg_table_name='scheduled_blocks' then entry:=data->'blocks'->new.id::text;
  else entry:=data->'exceptions'->(new.block_id::text||':'||new.ordinal::text); end if;
  if jsonb_typeof(entry->'r')='object' then new.calendar_reminders:=entry->'r'; end if;
  if jsonb_typeof(entry->'t')='boolean' then new.google_transparent:=(entry->>'t')::boolean; end if;
  return new;
end $$;
revoke all on function fieldwork_google.restore_calendar_fields() from public,anon,authenticated,service_role;
create trigger restore_calendar_fields before insert on public.scheduled_blocks for each row execute function fieldwork_google.restore_calendar_fields();
create trigger restore_calendar_fields before insert on public.calendar_exceptions for each row execute function fieldwork_google.restore_calendar_fields();
create or replace function public.restore_workspace(expected_owner uuid,backup jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare fields jsonb;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
  select jsonb_build_object('owner',expected_owner,'blocks',(select jsonb_object_agg(v->>'id',jsonb_build_object('r',v->'calendar_reminders','t',v->'google_transparent')) from jsonb_array_elements(backup->'blocks') v where v ? 'id'),
    'exceptions',(select jsonb_object_agg((v->>'block_id')||':'||(v->>'ordinal'),jsonb_build_object('r',v->'calendar_reminders','t',v->'google_transparent')) from jsonb_array_elements(backup->'exceptions') v where v ? 'block_id' and v ? 'ordinal')) into fields;
  perform set_config('fieldwork.restore_calendar',fields::text,true);
  perform public.restore_workspace_before_reminders(expected_owner,backup);
  perform set_config('fieldwork.restore_calendar','',true);
end $$;
