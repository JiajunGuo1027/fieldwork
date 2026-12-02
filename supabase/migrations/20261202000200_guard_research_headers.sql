-- Compare complete editable rows in the POST body. Descriptions stay out of URL filters.
create function public.change_research_header(expected_owner uuid, entity text, original jsonb, changes jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare saved jsonb; record_id uuid := (original->>'id')::uuid;
 p public.projects; m public.milestones;
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Session changed'; end if;
 if entity is null or entity not in ('projects','milestones') then raise exception 'Unknown research entity'; end if;
 perform pg_advisory_xact_lock(hashtextextended(expected_owner::text,0));
 execute format('select to_jsonb(r)-''owner_id'' from public.%I r where owner_id=$1 and id=$2 for update',entity)
 into saved using expected_owner,record_id;
 if saved is null or saved is distinct from original then raise exception 'Record changed. Reopen its details.'; end if;
 if changes is null then
   execute format('delete from public.%I where owner_id=$1 and id=$2',entity) using expected_owner,record_id;
 elsif entity='projects' then
   p:=jsonb_populate_record(null::public.projects,saved || changes);
   update public.projects set title=p.title,description=p.description,objective=p.objective,
     color=p.color,status=p.status,sort_order=p.sort_order,archived_at=p.archived_at
   where owner_id=expected_owner and id=record_id;
 else
   m:=jsonb_populate_record(null::public.milestones,saved || changes);
   update public.milestones set project_id=m.project_id,title=m.title,description=m.description,
     due=m.due,sort_order=m.sort_order,archived_at=m.archived_at
   where owner_id=expected_owner and id=record_id;
 end if;
end $$;
revoke all on function public.change_research_header(uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.change_research_header(uuid,text,jsonb,jsonb) to authenticated;
