-- The first minutes: what somebody can tick straight away on a long list, near them and well known (Alex, 29 Dec 2026).
-- Both tables come from scripts/import/well-known.mts and hold nothing of people.

-- In how many languages Wikipedia writes about a thing on a long list of ours. Only from three up: the rest is not known well.
create table public.known_things (
  entity_id bigint primary key references public.entities (id) on delete cascade,
  pages smallint not null
);
-- The best known ones of each long list, worked out once by the import, so nobody waits while a whole list is read.
create table public.list_well_known (
  list_id bigint not null references public.lists (id) on delete cascade,
  position smallint not null,
  entity_id bigint not null references public.entities (id) on delete cascade,
  primary key (list_id, position)
);
create index list_well_known_entity on public.list_well_known (entity_id);
alter table public.known_things enable row level security;
alter table public.list_well_known enable row level security;
create policy "Anyone can read" on public.known_things for select using (true);
create policy "Anyone can read" on public.list_well_known for select using (true);
revoke all on public.known_things, public.list_well_known from anon, authenticated;
grant select on public.known_things, public.list_well_known to anon, authenticated;

-- What to tick on a list of ours for somebody in a city, forty at most each time. `near`: in that city, or with fewer than
-- three there in its state or country. `wider`: the next place up when that is fewer than ten, or with a list as long as
-- McDonald's what is closest around the city. `known`: the best known ones anywhere.
-- In a place our own "Top museums in Amsterdam" goes first, then the best known, then what is closest to the middle.
-- It reads what is in the place and never the whole list, so a place with more than 800 of them is left out.
create function public.start_things(p_list bigint, p_city bigint default null) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_lat double precision; v_lng double precision; v_type int; v_size int;
  v_near jsonb; v_wider jsonb; v_ids bigint[]; v_known bigint[]; v_places bigint[]; v_place bigint; v_sizes int[]; k int;
begin
  select c.entity_type_id, z.members into v_type, v_size from public.lists l join public.catalogues c on c.id = l.catalogue_id left join public.list_sizes z on z.list_id = l.id
    where l.id = p_list and l.is_official and l.visibility = 'public' and l.taken_down_at is null;
  if not found then return null; end if;

  if p_city is not null then
    select e.lat, e.lng into v_lat, v_lng from public.entities e where e.id = p_city;
    -- From the city up, only where something of this list is and not too much.
    select array_agg(u.id order by u.step), array_agg(u.members order by u.step) into v_places, v_sizes from (
      select e.id, c.members, case t.key when 'city' then 1 when 'state' then 2 else 3 end as step
      from public.containment_closure cc
      join public.entities e on e.id = cc.ancestor_id
      join public.entity_types t on t.id = e.entity_type_id and t.key in ('city', 'state', 'country', 'territory')
      join public.list_place_counts c on c.list_id = p_list and c.place_id = e.id and c.members between 1 and 800
      where cc.descendant_id = p_city and cc.kind = 'geographic' and (t.key <> 'city' or e.id = p_city)) u;
    for k in 1 .. coalesce(cardinality(v_places), 0) loop
      continue when v_near is null and v_sizes[k] < 3 and k < cardinality(v_places);
      exit when v_wider is not null or (v_near is not null and jsonb_array_length(v_near -> 'rows') >= 10);
      v_place := v_places[k];
      select array_agg(x.entity_id order by x.nr) into v_ids from (
        select p.entity_id, row_number() over (order by t.rank nulls last, w.pages desc nulls last, (m.lat - v_lat) ^ 2 + ((m.lng - v_lng) * cos(radians(v_lat))) ^ 2 nulls last, p.entity_id) as nr
        from (select a.entity_id from public.list_member_places a where a.list_id = p_list and a.place_id = v_place offset 0) p
        cross join lateral (select a.lat, a.lng from public.list_members a where a.list_id = p_list and a.entity_id = p.entity_id and not a.excluded offset 0) m
        cross join lateral (select 1 from public.entities e where e.id = p.entity_id and not public.is_closed(e.attributes) offset 0) open
        left join public.known_things w on w.entity_id = p.entity_id
        left join (select a.entity_id, min(a.rank) as rank from public.lists l join public.catalogues c on c.id = l.catalogue_id and c.entity_type_id = v_type
          join public.list_members a on a.list_id = l.id and not a.excluded
          where l.city_id = p_city and l.is_official and l.visibility = 'public' and l.name like 'Top %' group by 1) t on t.entity_id = p.entity_id
        where (p_list, p.entity_id) not in (select o.list_id, o.entity_id from public.waiting_for_others() o)
        order by nr limit 40) x;
      if v_ids is null then continue; end if;
      if v_near is null then v_near := public.start_rows(p_list, v_ids, v_place);
      else v_wider := public.start_rows(p_list, v_ids, v_place); end if;
    end loop;
    if v_size > 10000 and v_lat is not null and v_wider is null and coalesce(jsonb_array_length(v_near -> 'rows'), 0) < 10
        and exists (select 1 from public.list_members m where m.list_id = p_list and m.lat is not null) then
      v_wider := jsonb_build_object('id', null, 'name', null, 'kind', 'around', 'rows',
        public.my_long_list_page(p_list, p_sort => 'near', p_limit => 40, p_lat => v_lat, p_lng => v_lng) -> 'rows');
    end if;
  end if;

  select array_agg(w.entity_id order by w.position) into v_known from public.list_well_known w
    where w.list_id = p_list and exists (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = w.entity_id and not m.excluded offset 0);
  return jsonb_build_object('near', v_near, 'wider', v_wider, 'known', public.start_rows(p_list, v_known, null) -> 'rows');
end $$;
-- These things as the rows of the list (none is none: without ids my_list_page() would read all of it), in this order, and what the place is called.
create function public.start_rows(p_list bigint, p_ids bigint[], p_place bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p_place::text, 'name', e.canonical_name, 'kind', t.key, 'rows', coalesce((
    select jsonb_agg(r.row order by array_position(p_ids, (r.row ->> 'id')::bigint))
    from jsonb_array_elements(public.my_list_page(p_list, p_sort => 'az', p_limit => 500, p_only => coalesce(p_ids, '{}')) -> 'rows') r(row)), '[]'))
  from (select 1) one left join public.entities e on e.id = p_place left join public.entity_types t on t.id = e.entity_type_id
$$;
revoke execute on function public.start_things(bigint, bigint), public.start_rows(bigint, bigint[], bigint) from public;
grant execute on function public.start_things(bigint, bigint), public.start_rows(bigint, bigint[], bigint) to anon, authenticated;
