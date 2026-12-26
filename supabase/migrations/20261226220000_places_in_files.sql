-- Places to find while somebody types stand in small files, one per piece of the map (scripts/places), not in the database.
-- Open data that anybody may read; only the secret key writes.
insert into storage.buckets (id, name, public) values ('places', 'places', true) on conflict (id) do nothing;

-- One that is put on a list becomes a thing like any other. It keeps the start of its id at Overture Maps, so the next
-- person who adds it gets the same thing, and what it is ("yoga studio").
create index entities_overture_idx on public.entities ((attributes ->> 'overture')) where attributes ? 'overture';

do $$
declare v text := pg_get_functiondef('public.put_on_own_list'::regproc); w text;
begin
  w := replace(v, $a$if x ->> 'osm' !~ '^[NWR][0-9]{1,15}$' then raise exception 'Unknown place'; end if;$a$,
    $b$if x ->> 'osm' !~ '^[NWR][0-9]{1,15}$' or x ->> 'overture' !~ '^[0-9a-f]{10}$' or length(x ->> 'kind') > 60 then raise exception 'Unknown place'; end if;$b$);
  if w = v then raise exception 'put_on_own_list: the check is not where it was'; end if;
  v := w;
  -- As with an id of OpenStreetMap: never trusted as a key by itself, because it comes from the person's own phone.
  w := replace(v, $a$      if v_id is null then
        insert into public.entities$a$, $b$      if v_id is null and x ->> 'overture' is not null then
        select e.id into v_id from public.entities e where e.attributes ? 'overture' and e.attributes ->> 'overture' = x ->> 'overture'
            and (e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')
              or e.status = 'unchecked' and e.canonical_name = v_name and abs(e.lat - v_lat) < 0.002 and abs(e.lng - v_lng) < 0.002)
          order by e.status = 'active' desc, e.created_by = v_me desc nulls last, e.id limit 1;
        v_id := public.resolve_entity(v_id);
      end if;
      if v_id is null then
        insert into public.entities$b$);
  if w = v then raise exception 'put_on_own_list: the insert is not where it was'; end if;
  v := w;
  w := replace(v, $a$'osm', x ->> 'osm')$a$, $b$'osm', x ->> 'osm', 'overture', x ->> 'overture', 'kind', nullif(trim(x ->> 'kind'), ''))$b$);
  if w = v then raise exception 'put_on_own_list: the details are not where they were'; end if;
  execute w;

  -- The page to change a list shows the icon of that kind.
  v := pg_get_functiondef('public.my_own_list'::regproc);
  w := replace(v, $a$e.name_key, e.created_by, t.key$a$, $b$e.name_key, e.attributes ->> 'kind' as what, e.created_by, t.key$b$);
  w := replace(w, $a$'type', type_key, 'rank'$a$, $b$'type', type_key, 'kind', what, 'rank'$b$);
  if strpos(w, 'as what') = 0 or strpos(w, $b$'kind', what$b$) = 0 then raise exception 'my_own_list: not as it was'; end if;
  execute w;
end $$;
