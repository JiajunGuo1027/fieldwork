-- Read-only evidence; no titles, identifiers, request headers or bodies returned.
select
  (select active from cron.job where jobname='fieldwork-calendar-qa') as timer_enabled,
  (select max(d.end_time) at time zone 'Asia/Hong_Kong' from cron.job_run_details d join cron.job c on d.jobid=c.jobid where c.jobname='fieldwork-calendar-qa' and d.status='succeeded') as timer_finished_hk,
  j.last_trigger,j.last_background at time zone 'Asia/Hong_Kong' as claimed_hk,
  j.last_background_success at time zone 'Asia/Hong_Kong' as succeeded_hk,j.error_code,
  (select status_code from net._http_response order by id desc limit 1) as latest_http_status,
  exists(select from public.scheduled_blocks s where s.owner_id=j.owner_id and s.title like 'FW4B QA · 4C Closed-browser witness %'
    and (s.starts_at at time zone 'Asia/Hong_Kong')::time='13:00' and s.calendar_reminders=
    '{"useDefault":false,"overrides":[{"method":"popup","minutes":15},{"method":"popup","minutes":60}]}'::jsonb) as changed_time_and_reminders
from fieldwork_google.calendar_jobs j join auth.users u on u.id=j.owner_id where u.email='fieldwork-qa-a@example.test';
