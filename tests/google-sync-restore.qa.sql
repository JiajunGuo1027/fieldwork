-- Run against fieldwork-qa after the dedicated-calendar synthetic round trip.
-- The only writes occur inside this rolled-back transaction, as the signed-in QA roles.
begin;
do $$
declare a uuid; b uuid;
begin
  select id into strict a from auth.users where email='fieldwork-qa-a@example.test';
  select id into strict b from auth.users where email='fieldwork-qa-b@example.test';
  if a=b or not exists(select from fieldwork_google.sync_targets where owner_id=a and calendar_name='Fieldwork QA 4B')
    then raise exception 'Dedicated QA target required'; end if;
  perform set_config('fieldwork_qa.owner_a',a::text,true);
  perform set_config('fieldwork_qa.owner_b',b::text,true);
end $$;
set local role authenticated;
do $$
declare a uuid:=current_setting('fieldwork_qa.owner_a')::uuid; b uuid:=current_setting('fieldwork_qa.owner_b')::uuid;
  source_data jsonb; restored jsonb; sample uuid;
begin
  perform set_config('request.jwt.claim.sub',a::text,true);
  source_data:=public.workspace_snapshot();
  if jsonb_array_length(source_data->'blocks')=0 or exists(select from jsonb_array_elements(source_data->'blocks') v
      where left(v->>'title',7)<>'FW4B QA') or source_data::text ~* 'token_cipher|refresh_token|cursor_token|fieldworkBinding'
    then raise exception 'Requires isolated synthetic source'; end if;
  sample:=(source_data->'blocks'->0->>'id')::uuid;
  source_data:=jsonb_set(jsonb_set(source_data,'{blocks,0,google_transparent}','true'),'{blocks,0,google_sync}','true');
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.restore_workspace(b,source_data);
  restored:=public.workspace_snapshot();
  if not exists(select from public.scheduled_blocks where id=sample and google_transparent and google_sync is null) or
    exists(select from public.scheduled_blocks where google_sync or external_event_id is not null) or
    jsonb_array_length(restored->'blocks')<>jsonb_array_length(source_data->'blocks') or
    jsonb_array_length(restored->'tasks')<>jsonb_array_length(source_data->'tasks') then
    raise exception 'Portable content or explicit opt-in failed'; end if;
end $$;
rollback;
