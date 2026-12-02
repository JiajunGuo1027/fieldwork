-- Read-only catalogue checks. This query returns no personal records or identifiers.
with expected(name) as (
  values ('projects'), ('milestones'), ('tasks'), ('task_dependencies'),
         ('scheduled_blocks'), ('calendar_categories'), ('calendar_exceptions'),
         ('calendar_settings'), ('daily_focus'), ('weekly_goals'),
         ('suggestions'), ('preferences')
)
select e.name, c.relrowsecurity as rls,
       has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as anon_has_access,
       p.roles, p.cmd, p.qual as read_policy, p.with_check as write_policy,
       (select count(*) from pg_policies x where x.schemaname='public' and x.tablename=e.name) as policy_count
from expected e
left join pg_class c on c.oid=to_regclass(format('public.%I', e.name))
left join pg_policies p on p.schemaname='public' and p.tablename=e.name and p.policyname='own_rows'
order by e.name;
