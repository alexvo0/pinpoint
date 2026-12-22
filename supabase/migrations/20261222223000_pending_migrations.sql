-- Lets the production build on Vercel wait until the database has every migration of the commit it builds
-- (scripts/db/wait-for-migrations.mjs). Takes migration names, returns those not applied yet. Names only, no data.
create or replace function public.pending_migrations(names text[])
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- plpgsql, so the test databases (which have no supabase_migrations schema) can still create it.
  return (
    select coalesce(array_agg(n order by n), '{}')
    from unnest(names) as n
    where not exists (select 1 from supabase_migrations.schema_migrations m where m.name = n)
  );
end
$$;

revoke execute on function public.pending_migrations(text[]) from public;
grant execute on function public.pending_migrations(text[]) to anon, authenticated;
