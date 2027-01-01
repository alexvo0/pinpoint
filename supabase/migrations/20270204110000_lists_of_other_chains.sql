-- Lists with the branches of other chains than McDonald's (Alex, 31 Dec 2026: Hard Rock Cafe, Buc-ee's, In-N-Out and Starbucks).
-- They are all of the kind "Chain restaurant". What somebody adds there gets the chain of that list, not always McDonald's.
do $$
declare f text; o text := '''{"brand": "McDonald''''s"}'''; v_fn regprocedure := (select p.oid from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'my_add_missing');
begin
  f := pg_get_functiondef(v_fn);
  if strpos(f, o) = 0 then raise exception 'my_add_missing has changed'; end if;
  execute replace(f, o, $new$jsonb_build_object('brand', coalesce((select e.attributes ->> 'brand' from public.list_members m join public.entities e on e.id = m.entity_id
        where m.list_id = l.id and m.entity_id <> v_id and e.attributes ? 'brand' limit 1), l.name))$new$);
end $$;
