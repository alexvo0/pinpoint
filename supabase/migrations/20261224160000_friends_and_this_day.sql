-- What friends did, on the page of a thing and in one row in Explore, and what you did on this day in earlier years.

-- Your friends' logs that you may see: never private ones, never things that others can't see yet, and nothing that stands on a
-- list whose progress they keep to themselves.
create function public.friends_logs()
returns table (friend uuid, thing bigint, rating smallint, day date, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.user_id, e.id, l.rating, case when l.occurred_precision <> 'unknown' then l.occurred_on end, l.created_at
  from public.friendships f
  join public.logs l on l.user_id = case when f.asker = (select auth.uid()) then f.asked else f.asker end
    and l.status = 'logged' and l.visibility <> 'private'
  left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
  join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id) and e.status <> 'draft'
  where f.status = 'friends' and (select auth.uid()) in (f.asker, f.asked)
    and not exists (
      select 1 from public.user_list_settings s
      join public.list_members lm on lm.list_id = s.list_id and lm.entity_id = e.id and not lm.excluded
      where s.user_id = l.user_id and s.progress_hidden)
$$;
revoke execute on function public.friends_logs() from public, anon, authenticated;

-- Friends who logged this thing, or something in it. The rating is the one they gave this thing itself, from their latest rated log.
create function public.thing_friends(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with who as (
    select l.friend,
      (array_agg(l.rating order by l.day desc nulls last, l.created_at desc) filter (where l.thing = p_id and l.rating is not null))[1] as rating
    from public.friends_logs() l
    join public.containment_closure cc on cc.descendant_id = l.thing and cc.ancestor_id = p_id
    -- They hide this one on a list, or said there that something in it doesn't count for it.
    where not exists (select 1 from public.list_tick_exceptions x where x.user_id = l.friend and x.entity_id = p_id)
      and not exists (
        select 1 from public.user_list_settings s
        join public.list_members lm on lm.list_id = s.list_id and lm.entity_id = p_id and not lm.excluded
        where s.user_id = l.friend and s.progress_hidden)
    group by l.friend
  )
  select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'name', p.display_name, 'avatar', p.avatar_url, 'rating', w.rating)
    order by w.rating desc nulls last, lower(p.display_name), p.username), '[]'::jsonb)
  from who w join public.profiles p on p.id = w.friend
$$;
revoke execute on function public.thing_friends(bigint) from public, anon;
grant execute on function public.thing_friends(bigint) to authenticated;

-- The newest logs of your friends: one entry per friend per day, with the best rated thing of that day in front, so that somebody
-- who ticks a whole list at once doesn't fill the row.
create function public.friends_newest(p_limit int default 12) returns jsonb
language sql stable security definer set search_path = '' as $$
  with days as (
    select l.friend, l.created_at::date as d, max(l.created_at) as at, count(distinct l.thing) as n,
      (array_agg(l.thing order by l.rating desc nulls last, l.created_at desc, l.thing))[1] as thing,
      (array_agg(l.rating order by l.rating desc nulls last, l.created_at desc, l.thing))[1] as rating
    from public.friends_logs() l
    where l.created_at > now() - interval '60 days'
    group by 1, 2
    order by at desc limit least(greatest(p_limit, 0), 50)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'username', p.username, 'name', p.display_name, 'avatar', p.avatar_url, 'at', x.at, 'more', x.n - 1, 'rating', x.rating,
    'id', e.id::text, 'thing', e.canonical_name, 'slug', e.slug, 'type', t.key,
    'street', nullif(e.attributes->>'address', '')) order by x.at desc), '[]'::jsonb)
  from days x
  join public.profiles p on p.id = x.friend
  join public.entities e on e.id = x.thing
  join public.entity_types t on t.id = e.entity_type_id
$$;
revoke execute on function public.friends_newest(int) from public, anon;
grant execute on function public.friends_newest(int) to authenticated;

-- What you did on this day in earlier years, newest first: only logs with a whole date. The day comes from the app, because the
-- database doesn't know what day it is where you are.
create function public.my_this_day(p_day date) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id::text, 'entity', e.id::text, 'name', e.canonical_name, 'slug', e.slug, 'type', t.key,
    'street', nullif(e.attributes->>'address', ''), 'years', extract(year from p_day)::int - extract(year from l.occurred_on)::int,
    'rating', l.rating, 'private', l.visibility = 'private') order by l.occurred_on desc, l.rating desc nulls last, l.id), '[]'::jsonb)
  from public.logs l
  left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
  join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id)
  join public.entity_types t on t.id = e.entity_type_id
  where l.user_id = (select auth.uid()) and l.status = 'logged' and l.occurred_precision = 'day'
    and l.occurred_on < p_day and to_char(l.occurred_on, 'MMDD') = to_char(p_day, 'MMDD')
$$;
revoke execute on function public.my_this_day(date) from public, anon;
grant execute on function public.my_this_day(date) to authenticated;
