-- Split a reviewed preview atomically. Keep the original receipt and source keys.
-- Nothing can be applied unless the snapshot seen by the owner is still current.
begin;
create function public.assistant_apply_known(target uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 u uuid:=auth.uid(); b fieldwork_ai.batches; ready jsonb; waiting jsonb; r jsonb;
begin
 if u is null then raise exception 'sign_in'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into strict b from fieldwork_ai.batches where owner_id=u and id=target for update;
 if b.state<>'pending' or b.basis is distinct from (public.assistant_context()->>'basis') then
   raise exception 'stale_preview';
 end if;
 select jsonb_agg(v order by n) filter (where v->'certain'='true'::jsonb),
        jsonb_agg(v order by n) filter (where v->'certain' is distinct from 'true'::jsonb)
 into ready,waiting from jsonb_array_elements(b.plan) with ordinality as p(v,n);
 if ready is null or waiting is null or b.reasons ? 'google' then raise exception 'cannot_split'; end if;
 -- A known row must not depend on anything that will stay in the inbox.
 if exists(select from jsonb_array_elements(ready) a, jsonb_array_elements(waiting) z
    where z->>'id' in (a->>'id',a->'fields'->>'project_id',a->'fields'->>'milestone_id',
                       a->'fields'->>'parent_id',a->'fields'->>'task_id'))
 then raise exception 'uncertain_reference'; end if;
 perform public.assistant_owner('dismiss',target);
 r:=public.assistant_submit('ready.'||target,fieldwork_ai.hash(ready),left(b.source,149)||' · ready',
    b.basis,ready,(b.reasons-'uncertain')||'["preview"]'::jsonb);
 if r->>'replayed'<>'false' then raise exception 'request_reused'; end if;
 perform public.assistant_owner('approve',(r->>'batch')::uuid);
 r:=public.assistant_submit('waiting.'||target,fieldwork_ai.hash(waiting),left(b.source,149)||' · inbox',
    public.assistant_context()->>'basis',waiting,b.reasons||'["uncertain"]'::jsonb);
 if r->>'replayed'<>'false' then raise exception 'request_reused'; end if;
 return public.assistant_owner();
end $$;
revoke all on function public.assistant_apply_known(uuid) from public,anon,service_role;
grant execute on function public.assistant_apply_known(uuid) to authenticated;
commit;
