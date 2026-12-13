-- Keep the navigation badge current without sending operation history on every page.
begin;
create index assistant_pending on fieldwork_ai.batches(owner_id) where state='pending';
create function public.assistant_pending_count() returns integer language sql stable security invoker set search_path='' as $$
 select count(*)::integer from fieldwork_ai.batches where owner_id=auth.uid() and state='pending';
$$;
revoke all on function public.assistant_pending_count() from public,anon,service_role;
grant execute on function public.assistant_pending_count() to authenticated;
commit;
