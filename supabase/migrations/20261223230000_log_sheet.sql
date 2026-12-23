set lock_timeout = '8s';
-- The pop-up behind the plus on Home (Alex, 23 Dec 2026): before typing, what is close by on the lists you follow; while
-- typing, the things on your lists first. What you don't follow comes separately, for a folded list below it.

-- Things around a spot, nearest first. The spot is used for this answer only and never stored. Definer, because the row rule
-- on entities keeps the map index from being used; it only gives things everybody can see.
create function public.things_near(p_lat double precision, p_lng double precision) returns table(id bigint, metres double precision)
language sql stable security definer rows 500 set search_path = '' as $$
  with spot as (select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g
                where p_lat between -90 and 90 and p_lng between -180 and 180)
  select e.id, extensions.st_distance(e.geog, (select g from spot))
  from public.entities e
  where e.status = 'active' and extensions.st_dwithin(e.geog, (select g from spot), 25000)
    and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
  order by e.geog operator(extensions.<->) (select g from spot)
  limit 1500
$$;
revoke all on function public.things_near(double precision, double precision) from public, anon, authenticated;
grant execute on function public.things_near(double precision, double precision) to authenticated;

-- mine: on a list you follow (of a list you follow in part, only what is in those parts). others: on another list.
-- lists: lists by name that you don't follow yet. close: nothing has the words typed, this only comes close.
create function public.my_log_things(p_q text default null, p_lat double precision default null, p_lng double precision default null) returns jsonb
language sql stable set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  q as (select public.f_unaccent(trim(coalesce(p_q, ''))) as s),
  mode as (select length(s) >= 2 as typed from q),
  follows as materialized (select f.list_id, f.whole from public.list_follows f, me where f.user_id = me.id),
  parts as materialized (select c.list_id, c.part_id from public.list_part_choices c, me where c.user_id = me.id and c.shown),
  own as materialized (
    select distinct coalesce(m.surviving_id, l.entity_id) as id from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null, me
    where l.user_id = me.id and l.status = 'logged'
  ),
  words as (select array_agg(x) as w from q, unnest(regexp_split_to_array(q.s, '\s+')) x where length(x) >= 1),
  named as materialized (
    select e.id, starts_with(e.name_key, (select s from q)) as prefix, extensions.word_similarity((select s from q), e.name_key)::float8 as score
    from public.entities e, words
    where e.id = any (array(select public.search_candidates((select s from q)) where (select typed from mode))) and e.status = 'active'
      and not exists (select 1 from unnest(words.w) x where strpos(e.name_key, x) = 0
                        and not exists (select 1 from public.entity_aliases a where a.entity_id = e.id and strpos(public.f_unaccent(a.alias), x) > 0))
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
  ),
  around as materialized (
    select n.id, n.metres from public.things_near(p_lat, p_lng) n where not (select typed from mode) and p_lat is not null and p_lng is not null
  ),
  hit as materialized (
    select id, prefix, score, false as close from named
    union all
    select c.id, false, c.score, true from public.search_close_candidates((select s from q)) c
      where (select typed from mode) and not exists (select 1 from named)
    union all
    -- What is close by, without what you logged already and what is closed.
    select a.id, false, 0, false from around a
      where a.id not in (select id from own) and not exists (select 1 from public.entities e where e.id = a.id and e.attributes ? 'closed')
  ),
  seen as materialized (
    select h.*, e.geog, e.canonical_name, e.entity_type_id as type, y.key = 'mcdonalds' as branch,
      exists (
        select 1 from public.list_members lm join follows f on f.list_id = lm.list_id
        where lm.entity_id = h.id and not lm.excluded and (f.whole or exists (
          select 1 from parts p join public.list_member_places mp on mp.list_id = p.list_id and mp.place_id = p.part_id
          where p.list_id = lm.list_id and mp.entity_id = h.id))) as mine
    from hit h join public.entities e on e.id = h.id join public.entity_types y on y.id = e.entity_type_id
  ),
  spot as (select case when p_lat between -90 and 90 and p_lng between -180 and 180
    then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography end as g),
  far as (
    select s.*, d.m as metres, row_number() over (partition by s.mine, s.type order by d.m, s.id) as of_type
    from seen s cross join lateral (select extensions.st_distance(s.geog, (select g from spot)) as m) d
  ),
  -- Best name first; between names that fit equally well (branches of McDonald's) the nearest. Close by, one category
  -- doesn't push the others out: after three of it the rest goes first.
  ranked as (
    select s.*, row_number() over (partition by s.mine
      order by (select not typed from mode) and s.of_type > 3, s.prefix desc, round(s.score::numeric, 1) desc, s.metres nulls last, length(s.canonical_name), s.canonical_name, s.id) as nr
    from far s
    -- A street far away (Museum Drive) is not what somebody means, unless branches are all there is.
    where not (s.branch and not s.prefix and coalesce(s.metres, 1e9) > 100000 and exists (select 1 from seen x where not x.branch))
  ),
  top as materialized (select * from ranked where nr <= case when (select typed from mode) then case when mine then 12 else 8 end else 5 end),
  reached as materialized (select r.entity_id from public.my_reached_entities() r),
  out as (
    select t.mine, t.nr, t.close, jsonb_build_object(
      'id', t.id::text, 'name', t.canonical_name, 'slug', e.slug, 'type', y.key, 'street', e.attributes ->> 'street',
      'closed', e.attributes -> 'closed', 'reopens', e.attributes -> 'reopens', 'repeatable', y.repeatable, 'metres', round(t.metres),
      'done', exists (select 1 from reached r where r.entity_id = t.id), 'logged', exists (select 1 from own o where o.id = t.id),
      'country', (select case when jsonb_array_length(c) = 1 then c -> 0 ->> 'code' end from public.thing_countries(t.id) c),
      -- For what you don't follow: the list it is on, Pinpoint's own and the shortest first.
      'list', case when not t.mine then (
        select jsonb_build_object('name', l.name, 'slug', l.slug) from public.list_members lm
        join public.lists l on l.id = lm.list_id left join public.list_sizes z on z.list_id = l.id
        where lm.entity_id = t.id and not lm.excluded and l.derived_from_entity_id is null and (l.is_official or l.visibility = 'public')
        order by l.is_official desc, z.members, l.id limit 1) end) as j
    from top t join public.entities e on e.id = t.id join public.entity_types y on y.id = e.entity_type_id
  )
  select jsonb_build_object(
    'mine', coalesce((select jsonb_agg(j order by nr) from out where mine), '[]'),
    'others', coalesce((select jsonb_agg(j order by nr) from out where not mine and (j -> 'list' <> 'null' or (select typed from mode))), '[]'),
    'lists', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug, 'icon', l.icon, 'hue', l.hue, 'type', y.key, 'total', z.members) order by s.nr)
      from public.search_lists((select s from q), 6) with ordinality s(id, nr)
      join public.lists l on l.id = s.id join public.list_sizes z on z.list_id = l.id and z.members > 0
      left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types y on y.id = c.entity_type_id
      where (select typed from mode) and l.id not in (select list_id from follows)), '[]'),
    'close', coalesce((select bool_or(close) from out), false))
$$;
revoke all on function public.my_log_things(text, double precision, double precision) from public, anon;
grant execute on function public.my_log_things(text, double precision, double precision) to authenticated;
