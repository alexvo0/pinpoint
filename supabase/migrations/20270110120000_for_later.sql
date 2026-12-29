-- For later, the page (Alex, 29 Dec 2026): everything somebody saved in one answer, with where it is, so the page can filter by
-- category and place, draw a map and put the nearest first. Something ticked since is no longer for later, as in my_logs_page().
create function public.my_later() returns jsonb
language sql stable set search_path = '' as $$
  with saved as (
    select distinct on (x.entity_id) x.* from (
      select l.id, coalesce(m.surviving_id, l.entity_id) as entity_id, l.created_at, l.note
      from public.logs l
      left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
      where l.user_id = (select auth.uid()) and l.status = 'wishlisted') x
    order by x.entity_id, x.created_at desc
  ),
  page as (
    select s.* from saved s
    -- Read once and compared by hash, however much somebody logged.
    where s.entity_id not in (
      select coalesce(m.surviving_id, d.entity_id) from public.logs d left join public.entity_merges m on m.merged_id = d.entity_id and m.unmerged_at is null
      where d.user_id = (select auth.uid()) and d.status = 'logged')
    order by s.created_at desc, s.id desc limit 1000
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id::text, 'name', e.canonical_name, 'slug', e.slug, 'type', t.key, 'category', coalesce(up.key, t.key), 'note', p.note,
      'street', coalesce(nullif(e.attributes ->> 'known', ''), nullif(e.attributes ->> 'address', '')),
      'lat', e.lat, 'lng', e.lng, 'town', nullif(e.attributes ->> 'city', ''),
      'closed', e.attributes ->> 'closed', 'reopens', e.attributes ->> 'reopens',
      -- Only what the line below the name says.
      'about', (select jsonb_object_agg(a.key, a.value) from jsonb_each(e.attributes) a where a.key in
        ('area', 'clubs', 'author', 'writer', 'architect', 'released', 'year', 'make', 'maker', 'town', 'from', 'to', 'iata', 'kind', 'pieces', 'landmark_type', 'museum_type')),
      'city', at.city, 'countries', public.thing_countries(e.id)
    ) order by p.created_at desc, p.id desc), '[]')
  from page p
  join public.entities e on e.id = p.entity_id
  join public.entity_types t on t.id = e.entity_type_id
  left join public.entity_types up on up.id = t.shown_under_id
  -- An airport is in its city without counting for it, so that is read as well.
  left join lateral (
    select jsonb_build_object('id', c.id::text, 'name', c.canonical_name) as city
    from (
      select g.ancestor_id, g.depth from public.containment_closure g where g.descendant_id = e.id and g.kind = 'geographic' and g.depth > 0
      union all
      select el.place_id, 1 from public.entity_locations el where el.entity_id = e.id offset 0
    ) g
    join public.entities c on c.id = g.ancestor_id
    join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
    order by g.depth, c.id limit 1
  ) at on true
$$;
revoke execute on function public.my_later() from public, anon;
grant execute on function public.my_later() to authenticated;
