-- A rating keeps its half points: 8.5 out of 10 stays 8.5 (Alex, 29 Dec 2026). It is still 1 to 10, now in steps of a half.
-- Who looks in stars sees the nearest half star; that is worked out in the app, never stored.

alter table public.logs drop constraint logs_rating_check;
alter table public.logs alter column rating type real;
alter table public.logs add constraint logs_rating_check check (rating between 1 and 10 and rating * 2 = floor(rating * 2));

-- These three give the rating as a column, and Postgres doesn't change the kind of a column of a function that is there.
do $$
declare f record; g record; v_def text;
begin
  for f in select p.oid, p.oid::regprocedure::text as name, coalesce(p.proacl, acldefault('f', p.proowner)) as acl from pg_proc p
    where p.oid in ('public.friends_logs(timestamptz, bigint)'::regprocedure, 'public.my_logs_by_thing()'::regprocedure, 'public.my_logs_for(bigint)'::regprocedure)
  loop
    v_def := replace(pg_get_functiondef(f.oid), 'rating smallint', 'rating real');
    if v_def = pg_get_functiondef(f.oid) then raise exception '% has changed', f.name; end if;
    execute 'drop function ' || f.name;
    execute v_def;
    -- The same people may call it as before, and nobody else.
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.name);
    for g in select a.grantee from aclexplode(f.acl) a where a.privilege_type = 'EXECUTE' loop
      execute format('grant execute on function %s to %s', f.name, case when g.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(g.grantee)) end);
    end loop;
  end loop;
end $$;

-- And these two read it from what the app sent.
do $$
declare f regprocedure; v_def text; v_new text;
begin
  foreach f in array array['public.my_save_log(jsonb)'::regprocedure, 'public.my_log_many(jsonb)'::regprocedure] loop
    v_def := pg_get_functiondef(f);
    v_new := replace(replace(v_def, '(x ->> ''rating'')::smallint', '(x ->> ''rating'')::real'), 'v_rating smallint := (p ->> ''rating'')::smallint', 'v_rating real := (p ->> ''rating'')::real');
    if v_new = v_def then raise exception '% has changed', f; end if;
    execute v_new;
  end loop;
end $$;
