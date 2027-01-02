-- "Made by you": every list somebody made, with who sees it, its followers and what there is to answer (Alex, 2 Jan 2027).
-- todo: ideas of people who help, suggestions of others, and what my_list_look() finds.
create function public.my_made_lists() returns jsonb language sql stable security definer set search_path = '' as $$
  with l as materialized (
    select x.*, (select count(*) from public.list_follows f where f.list_id = x.id and f.user_id <> x.owner_id)::int as followers,
      (select count(*) from public.list_follows f where f.list_id = x.id and f.user_id <> x.owner_id and f.followed_at > now() - interval '7 days')::int as fresh,
      exists (select 1 from public.list_follows f where f.list_id = x.id and f.user_id = x.owner_id and f.on_home) as home
    from public.lists x where x.owner_id = auth.uid() and auth.uid() is not null)
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug, 'path', '/' || p.username || '/l/' || l.address, 'category', public.list_category(l.id), 'icon', l.icon, 'hue', l.hue,
      'cover', (select h.storage_path from public.list_photos h where h.id = l.cover_id),
      'sees', case when l.visibility <> 'private' then 'public' when l.for_friends then 'friends' else 'private' end,
      'things', coalesce((select z.members from public.list_sizes z where z.list_id = l.id), 0), 'followers', l.followers, 'fresh', l.fresh, 'home', l.home,
      'state', case when l.taken_down_at is not null then 'taken_down' when l.review_state = 'waiting' then 'waiting' end,
      'ideas', case when exists (select 1 from public.list_ideas i where i.list_id = l.id and i.status = 'open') then public.my_list_ideas(l.id) end,
      'said', case when exists (select 1 from public.suggestions s where s.list_id = l.id and s.status = 'open' and s.kind <> 'report') then public.my_list_suggestions(l.id) end,
      'look', case when l.taken_down_at is null then nullif(public.my_list_look(l.id), '{}') end))
    order by (l.visibility <> 'private') desc, l.followers desc, l.for_friends desc, l.name, l.id), '[]')
  from l join public.profiles p on p.id = l.owner_id;
$$;

-- For the left column of a computer and the menu on a phone: how many lists, and how much there is to do on them.
create function public.my_made_count() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lists', count(*), 'todo', coalesce(sum(coalesce(jsonb_array_length(x -> 'ideas'), 0) + coalesce(jsonb_array_length(x -> 'said'), 0)
    + coalesce(jsonb_array_length(x #> '{look,closed}'), 0) + coalesce(jsonb_array_length(x #> '{look,twice}'), 0) + coalesce(jsonb_array_length(x #> '{look,new}'), 0)), 0))
  from jsonb_array_elements(public.my_made_lists()) x;
$$;
revoke execute on function public.my_made_lists(), public.my_made_count() from public, anon;
grant execute on function public.my_made_lists(), public.my_made_count() to authenticated;

-- Health counts the questions of Home and of the page with your own lists where they belong.
create or replace function public.health_area(p_what text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_what like 'admin\_%' or p_what like 'page:/admin%' or p_what = 'is_admin' then 'admin'
    when p_what like '%search%' then 'search'
    when p_what like 'explore%' or p_what in ('lists_near', 'city_near', 'friends_newest', 'part_follower_counts', 'page:/explore') then 'explore'
    when p_what like 'my\_home%' or p_what like 'my\_followed%' or p_what in ('my_lists_reached', 'my_list_lines', 'my_log_things', 'my_this_day', 'my_been', 'my_made_count', 'page:/', 'page:/home') then 'home'
    when p_what like 'my\_list\_%' or p_what like 'list\_%' or p_what in ('my_long_list_page', 'my_part_pills', 'my_ticked_points', 'my_type_ticks', 'my_chosen_parts', 'my_moments', 'my_made_lists', 'page:/made')
      or p_what like 'page:/l/%' then 'list'
    when p_what like 'thing\_%' or p_what in ('entity_images', 'my_through', 'my_linked') or p_what like 'page:/e/%' then 'thing'
    else 'rest' end;
$$;
