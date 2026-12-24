-- Explore, the first minutes and the start of search all begin with every list there is. They asked for them as rows, of which
-- the API gives at most 1,000: with more lists some would have been missing, without anybody noticing. Now one answer holds them
-- all, and says only what is not the ordinary: no empty fields, no "public", no "none".
create function public.explore_lists() returns jsonb
language sql stable set search_path to ''
as $$
  with l as materialized (
    select * from public.lists x where x.is_official and x.derived_from_entity_id is null
    union all
    -- What people made for everyone: the newest thousand.
    (select * from public.lists x where not x.is_official and x.owner_id is not null and x.visibility = 'public'
       and x.review_state <> 'declined' and x.derived_from_entity_id is null
     order by x.created_at desc, x.id desc limit 1000)
  ),
  followers as materialized (select f.list_id, f.followers from public.list_follower_counts(array(select l.id from l)) f),
  under as materialized (
    select b.list_id, jsonb_agg(b.theme_id order by b.theme_id) as themes from public.list_browse_themes b
    where b.list_id in (select l.id from l) group by 1
  )
  select jsonb_build_object(
    'themes', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'key', t.key, 'name', t.name) order by t.position) from public.themes t), '[]'),
    'lists', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', l.id, 'name', l.name, 'slug', l.slug, 'icon', l.icon, 'hue', l.hue, 'official', nullif(l.is_official, false),
        'city', l.city_id, 'visibility', nullif(l.visibility::text, 'public'), 'owner', l.owner_id, 'org', l.maker_org_id,
        'review', nullif(l.review_state, 'none'), 'approved', l.org_approved_at,
        'type', t.key, 'under', u.key, 'themes', b.themes, 'total', nullif(z.members, 0), 'followers', nullif(f.followers, 0)))
        order by l.is_official desc, l.created_at desc, l.id desc)
      from l
      left join public.catalogues c on c.id = l.catalogue_id
      left join public.entity_types t on t.id = c.entity_type_id
      left join public.entity_types u on u.id = t.shown_under_id
      left join public.list_sizes z on z.list_id = l.id
      left join followers f on f.list_id = l.id
      left join under b on b.list_id = l.id), '[]'))
$$;
revoke execute on function public.explore_lists() from public;
grant execute on function public.explore_lists() to anon, authenticated, service_role;
