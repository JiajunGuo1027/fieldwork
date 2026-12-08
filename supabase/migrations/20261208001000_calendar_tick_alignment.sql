-- Keep the next cloud tick even if a browser ran a few seconds earlier.
create function fieldwork_google.align_next_calendar_tick() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.due_at := date_bin(interval '15 minutes', new.last_success,
                         timestamptz '2000-01-01 00:00+00') + interval '15 minutes';
  return new;
end $$;
revoke all on function fieldwork_google.align_next_calendar_tick() from public, anon, authenticated, service_role;

create trigger align_next_calendar_tick before update of last_success on fieldwork_google.calendar_jobs
for each row when (new.last_success is distinct from old.last_success and new.error_code is null and new.dirty <= new.handled)
execute function fieldwork_google.align_next_calendar_tick();
