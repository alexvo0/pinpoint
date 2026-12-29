-- The map of a list with more than 4,000 places (Alex, 29 Dec 2026): far out only what you ticked, close by what is in view too.
-- my_list_map() went through the whole list again at every move of such a map: 37,000 blocks and up to 5.6 seconds. Now your own
-- come once, and list_map_view() reads only what is in view, from an index of its own.

create index if not exists list_members_on_map on public.list_members (list_id, lng, lat) include (entity_id) where not excluded and lat is not null and lng is not null;

-- What is on a list inside this view, as [lng, lat, id]; null when that is more than p_most. The same for everybody who sees the list.
create or replace function public.list_map_view(p_list_id bigint, p_west float8, p_south float8, p_east float8, p_north float8,
  p_part bigint default null, p_fact text default null, p_most int default 400)
returns jsonb language sql stable set search_path to '' as $$
  with v as (
    select lm.lng, lm.lat, lm.entity_id from public.list_members lm
    where lm.list_id = p_list_id and not lm.excluded and lm.lat is not null and lm.lng is not null
      and lm.lng between p_west and p_east and lm.lat between p_south and p_north
      and (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and (p_part is null or exists (
        select 1 from public.list_member_places pc
        where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
    limit least(p_most, 4000) + 1
  )
  select case when count(*) <= least(p_most, 4000)
    then coalesce(jsonb_agg(jsonb_build_array(round(v.lng::numeric, 5), round(v.lat::numeric, 5), v.entity_id::text)), '[]') end from v
$$;
revoke execute on function public.list_map_view(bigint, float8, float8, float8, float8, bigint, text, int) from public;
grant execute on function public.list_map_view(bigint, float8, float8, float8, float8, bigint, text, int) to anon, authenticated;

-- What somebody ticked on a list, as [x, y, lng, lat, id]: x and y for the still map, the rest for the one you can move.
drop function public.my_ticked_points(bigint, bigint);
create function public.my_ticked_points(p_list_id bigint, p_part bigint default null, p_fact text default null)
returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(
      round(((e.lng::float8 + 180) / 360 * 1000)::numeric, 2),
      round(((1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, e.lat::float8))) / 2)) / pi()) / 2 * 1000)::numeric, 2),
      round(e.lng::numeric, 5), round(e.lat::numeric, 5), e.id::text)), '[]')
  from public.my_reached_for(p_list_id) r
  cross join lateral (select m.entity_id from public.list_members m where m.list_id = p_list_id and m.entity_id = r.entity_id and not m.excluded offset 0) lm
  join public.entities e on e.id = lm.entity_id and e.lat is not null and e.lng is not null
  where not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id)
    and (p_fact is null or public.fact_matches(e.attributes, p_fact))
    and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
$$;
revoke execute on function public.my_ticked_points(bigint, bigint, text) from public, anon;
grant execute on function public.my_ticked_points(bigint, bigint, text) to authenticated;

-- A list of up to p_whole places comes whole, with your ticks. Of a longer one only your own come ('whole': false).
-- The view, cell and single it takes are not used any more; they stay for pages that were open before this.
create or replace function public.my_list_map(p_list_id bigint, p_part bigint default null, p_west float8 default -180, p_south float8 default -90,
  p_east float8 default 180, p_north float8 default 90, p_cell float8 default 10, p_whole int default 4000, p_single int default 600, p_fact text default null)
returns jsonb language plpgsql stable set search_path to '' as $$
begin
  if coalesce(case when p_part is null
      then (select z.members from public.list_sizes z where z.list_id = p_list_id)
      else (select c.members from public.list_place_counts c where c.list_id = p_list_id and c.place_id = p_part) end, 0) > p_whole then
    if (select auth.uid()) is null then return '{"whole": false, "points": []}'; end if;
    return (select jsonb_build_object('whole', false, 'points', coalesce(jsonb_agg(jsonb_build_array(p -> 2, p -> 3, 1, 1, p -> 4, null)), '[]'))
      from jsonb_array_elements(public.my_ticked_points(p_list_id, p_part, p_fact)) p);
  end if;
  return (
    with r as (select entity_id from public.my_reached_for(p_list_id)),
    -- Only a list with countries on it needs their codes.
    land as materialized (
      select e.id, e.natural_key from public.entity_types t join public.entities e on e.entity_type_id = t.id
      where t.key = 'country' and exists (select 1 from public.list_types ty where ty.list_id = p_list_id and ty.entity_type_id = t.id)
    )
    -- One point: [lng, lat, done, 1, id, ISO code when it is a country].
    select jsonb_build_object('whole', true, 'points', coalesce(jsonb_agg(jsonb_build_array(round(lm.lng::numeric, 5), round(lm.lat::numeric, 5),
      (lm.entity_id in (select entity_id from r) and not exists (
        select 1 from public.list_tick_exceptions x
        where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id))::int,
      1, lm.entity_id::text, land.natural_key)), '[]'))
    from public.list_members lm
    left join land on land.id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded and lm.lat is not null and lm.lng is not null
      and (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and (p_part is null or exists (
        select 1 from public.list_member_places pc
        where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id)));
end $$;

-- The groups of a long list are a grey haze now, in smaller squares.
do $$
declare d text := pg_get_functiondef('public.my_list_points(bigint,bigint,int,text)'::regprocedure);
  old text := 'greatest(1.0, sqrt((select c from n)::float / p_max) * 4)';
begin
  if strpos(d, old) = 0 then raise exception 'my_list_points has changed'; end if;
  execute replace(d, old, '4.0');
end $$;

do $$
declare d text := pg_get_functiondef('public.health_area(text)'::regprocedure);
begin
  if strpos(d, '''my_ticked_points''') = 0 then raise exception 'health_area has changed'; end if;
  execute replace(d, '''my_ticked_points''', '''my_ticked_points'', ''list_map_view''');
end $$;
