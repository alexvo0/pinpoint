-- The pop-up for logging: the thing somebody stands at comes apart (also when it is on none of their lists, or logged before),
-- at most two branches of a chain close by, and per thing the details its lists ask for.
do $$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('public.my_log_things(text,double precision,double precision)'::regprocedure);
  for a, b in values
    ('where a.id not in (select id from own) and not exists', 'where (a.metres <= 150 or a.id not in (select id from own)) and not exists'),
    ('  -- Best name first; between names',
     '  -- Where they are now: a few streets at most, because the spot comes rounded. Never a city or a country, whose spot is only its middle.
  here as materialized (
    select f.id from far f join public.entity_types y on y.id = f.type
    where not (select typed from mode) and f.metres <= 150 and y.key not in (''country'', ''continent'', ''state'', ''territory'', ''city'', ''capital'')
    order by f.mine desc, f.branch, f.metres, f.id limit 1
  ),
  -- Best name first; between names'),
    ('coalesce(s.metres, 1e9) > 100000 and exists (select 1 from seen x where not x.branch))
  ),',
     'coalesce(s.metres, 1e9) > 100000 and exists (select 1 from seen x where not x.branch))
      -- Close by: two of a chain are enough, and what was logged before is only there for where they are now.
      and ((select typed from mode) or s.id not in (select h.id from here h) and s.id not in (select o.id from own o) and not (s.branch and s.of_type > 2))
    union all
    select s.*, 0 from far s where s.id in (select h.id from here h)
  ),'),
    ('  reached as materialized', '  -- What the lists they follow or made ask on top of the category.
  asks as materialized (
    select x.id, jsonb_agg(to_jsonb(x) - ''id'' order by x.position, x.field_key) as fields from (
      select distinct on (t.id, c.field_key) t.id, c.field_key, c.placement, c.position, c.label_override, c.options_override
      from top t join public.list_members lm on lm.entity_id = t.id and not lm.excluded join public.list_log_fields c on c.list_id = lm.list_id
      where lm.list_id in (select list_id from follows) or lm.list_id in (select l.id from public.lists l, me where l.owner_id = me.id)
      order by t.id, c.field_key, c.position) x
    group by x.id
  ),
  reached as materialized'),
    ('''repeatable'', y.repeatable,', '''repeatable'', y.repeatable, ''kind'', y.id, ''asks'', (select a.fields from asks a where a.id = t.id),'),
    ('from out where mine)', 'from out where mine and nr > 0)'),
    ('from out where not mine and', 'from out where not mine and nr > 0 and'),
    ('  select jsonb_build_object(
    ''mine'',', '  select jsonb_build_object(
    ''here'', (select j from out where nr = 0),
    ''mine'',')
  loop
    if strpos(d, a) = 0 then raise exception 'my_log_things has changed: %', a; end if;
    d := replace(d, a, b);
  end loop;
  execute d;
end $$;

-- The lists somebody follows, the one they last logged on first: where the pop-up starts when nothing is close by.
create function public.my_log_lists() returns jsonb
language sql stable set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  follows as materialized (select f.list_id, f.whole, f.way, f.position from public.list_follows f, me where f.user_id = me.id),
  did as materialized (
    select coalesce(m.surviving_id, l.entity_id) as id, l.created_at, null::text as way from public.logs l
      left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null, me
      where l.user_id = me.id and l.status = 'logged'
    union all
    select w.entity_id, w.created_at, w.way from public.way_ticks w, me where w.user_id = me.id
  ),
  last as (
    select distinct on (f.list_id) f.list_id, d.id, d.created_at from follows f
    join public.list_members lm on lm.list_id = f.list_id and not lm.excluded join did d on d.id = lm.entity_id and d.way is not distinct from f.way
    where f.whole or exists (select 1 from public.list_part_choices c join public.list_member_places p on p.list_id = c.list_id and p.place_id = c.part_id, me
      where c.user_id = me.id and c.shown and c.list_id = f.list_id and p.entity_id = lm.entity_id)
    order by f.list_id, d.created_at desc
  ),
  top as (select f.*, l.id, l.created_at from follows f left join last l on l.list_id = f.list_id order by l.created_at desc nulls last, f.position nulls last, f.list_id limit 6)
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'icon', l.icon, 'hue', l.hue, 'type', y.key, 'way', t.way, 'last', e.canonical_name,
    'parts', case when not t.whole then (select jsonb_agg(jsonb_build_object('id', c.part_id::text, 'name', n.name, 'own', n.own, 'fact', n.fact) order by n.name)
      from public.list_part_choices c join public.part_names n on n.id = c.part_id, me where c.user_id = me.id and c.list_id = t.list_id and c.shown) end)
    order by t.created_at desc nulls last, t.position nulls last, t.list_id), '[]')
  from top t join public.lists l on l.id = t.list_id left join public.catalogues g on g.id = l.catalogue_id
  left join public.entity_types y on y.id = g.entity_type_id left join public.entities e on e.id = t.id
$$;
revoke all on function public.my_log_lists() from public, anon, authenticated;
grant execute on function public.my_log_lists() to authenticated;
