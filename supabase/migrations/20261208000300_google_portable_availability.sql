-- A free event is still free after a portable restore, including individual
-- occurrences. The earlier restore wrapper already neutralizes sync eligibility.
alter function public.restore_workspace(uuid,jsonb) rename to restore_workspace_before_availability;
create function public.restore_workspace(expected_owner uuid,backup jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
  perform public.restore_workspace_before_availability(expected_owner,backup);
  update public.scheduled_blocks b set google_transparent=(v->>'google_transparent')::boolean
    from jsonb_array_elements(backup->'blocks') v
    where b.owner_id=expected_owner and b.id=(v->>'id')::uuid and jsonb_typeof(v->'google_transparent')='boolean'
    and b.google_transparent is distinct from (v->>'google_transparent')::boolean;
  update public.calendar_exceptions e set google_transparent=(v->>'google_transparent')::boolean
    from jsonb_array_elements(backup->'exceptions') v
    where e.owner_id=expected_owner and e.block_id=(v->>'block_id')::uuid and e.ordinal=(v->>'ordinal')::integer
    and jsonb_typeof(v->'google_transparent')='boolean' and e.google_transparent is distinct from (v->>'google_transparent')::boolean;
end $$;
revoke all on function public.restore_workspace(uuid,jsonb) from public,anon;
grant execute on function public.restore_workspace(uuid,jsonb) to authenticated;
