-- Only use with --remote=mfpaslmieuhdradwvynv. No remote API calls. Always roll back.
begin;
do $$
declare
  a uuid;
  b uuid;
  legacy uuid := gen_random_uuid();
  skipped uuid := gen_random_uuid();
  foreign_row uuid := gen_random_uuid();
  gen uuid;
  r jsonb;
  review jsonb;
  approval jsonb;
begin
  select id into strict a from auth.users where email='fieldwork-qa-regression-a@example.test';
  select id into strict b from auth.users where email='fieldwork-qa-regression-b@example.test';
  if a=b or exists(select from fieldwork_google.connections where owner_id in (a,b))
    or exists(select from fieldwork_google.sync_targets where owner_id in (a,b))
    or exists(select from public.scheduled_blocks where owner_id in (a,b)) then
    raise exception 'Empty, disconnected regression pair required';
  end if;
  if has_function_privilege('authenticated','public.google_sync_target(uuid,text,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.google_sync_target(uuid,text,jsonb)','EXECUTE')
    or has_function_privilege('service_role','public.google_sync_target_before_review(uuid,text,jsonb)','EXECUTE') then
    raise exception 'RPC privilege regression';
  end if;
  insert into public.scheduled_blocks(owner_id,id,title,starts_at,ends_at,google_sync) values
    (a,legacy,'Pre-upgrade',now(),now()+interval '20 minutes',null),
    (a,skipped,'Preselected',now(),now()+interval '25 minutes',true),
    (b,foreign_row,'Foreign',now(),now()+interval '30 minutes',true);
  insert into fieldwork_google.connections(owner_id,token_cipher,account,scopes)
  values(a,'inert-fixture','qa-review@example.test','["https://www.googleapis.com/auth/calendar.app.created"]')
    returning generation into gen;
  r:=public.google_sync_target(a,'reserve',jsonb_build_object('generation',gen));
  perform public.google_sync_target(a,'bind',jsonb_build_object('generation',gen,'receipt',r->>'receipt',
    'calendarId','qa-review@group.calendar.google.com','name','Fieldwork QA 4B'));
  r:=public.google_sync_target(a,'status','{}');
  review:=r->'initialReview';
  if r->>'enabled' is distinct from 'false' or jsonb_array_length(review->'items') is distinct from 2
    or review::text like '%Foreign%' then raise exception 'Bad initial selection'; end if;
  begin
    perform public.google_sync_target(a,'enable',jsonb_build_object('generation',gen));
    raise exception 'Enabled before confirmation';
  exception when others then
    if sqlerrm <> 'Review first sync before enabling' then raise; end if;
  end;
  approval:=jsonb_build_object('generation',gen,'digest',review->>'digest','confirmed',true,'ids',jsonb_build_array(foreign_row));
  if public.google_sync_target(a,'approve',approval) is distinct from 'false'::jsonb then
    raise exception 'Crossed ownership'; end if;
  approval:=approval||jsonb_build_object('ids',jsonb_build_array(legacy));
  update public.scheduled_blocks set title='Updated' where owner_id=a and id=legacy;
  if public.google_sync_target(a,'approve',approval) is distinct from 'false'::jsonb then
    raise exception 'Approved stale date'; end if;
  review:=public.google_sync_target(a,'status','{}')->'initialReview';
  approval:=approval||jsonb_build_object('digest',review->>'digest');
  if public.google_sync_target(a,'approve',approval) is distinct from 'true'::jsonb then
    raise exception 'Approval failed'; end if;
  if public.google_sync_target(a,'approve',approval) is distinct from 'false'::jsonb then
    raise exception 'Replayed approval'; end if;
  r:=public.google_event_mapping(a,'status','{}');
  if jsonb_array_length(r)<>1 or r#>>'{0,blockId}' is distinct from legacy::text
    or exists(select from fieldwork_google.calendar_jobs where owner_id=a and enabled)
    or not exists(select from public.scheduled_blocks where owner_id=b and id=foreign_row and google_sync)
    then raise exception 'Unexpected selection or job'; end if;
end $$;
select 'passed' as review_checks;
rollback;
