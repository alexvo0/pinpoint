-- What comes back as "a year ago" on Home and in the diary (Alex, 2 Jan 2027): what happened on that day and where people
-- travel to, never a film or a McDonald's, and the rest only when somebody made it special.
create function public.memory_kind(p_category text) returns text
language sql immutable parallel safe set search_path = ''
as $$
  select case
    when p_category in ('artist', 'musical', 'play', 'opera', 'event', 'festival', 'stadium', 'race_track',
      'national_park', 'whs', 'whs_component', 'wonder', 'mountain', 'climb', 'walk', 'scenic_road', 'rail_journey', 'ski_resort', 'theme_park',
      'continent', 'country', 'territory', 'state', 'city') then 'always'
    when p_category in ('film', 'book', 'series', 'video_game', 'board_game', 'mcdonalds', 'food_chain',
      'airport', 'airline', 'plane_type', 'station') then 'never'
    else 'special' end
$$;
revoke execute on function public.memory_kind(text) from public, anon;
grant execute on function public.memory_kind(text) to authenticated;

-- "special": a photo, company or 9 out of 10. Not a note, because a review that came in with a file is one.
-- Where somebody lives is no memory, when they filled that in.
create or replace function public.my_this_day(p_day date) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id::text, 'entity', e.id::text, 'name', e.canonical_name, 'slug', e.slug, 'type', t.key,
    'street', coalesce(nullif(e.attributes ->> 'known', ''), nullif(e.attributes ->> 'address', '')),
    'years', extract(year from p_day)::int - extract(year from l.occurred_on)::int,
    'rating', l.rating, 'private', l.visibility = 'private') order by l.occurred_on desc, l.rating desc nulls last, l.id), '[]'::jsonb)
  from public.logs l
  left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
  join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id)
  join public.entity_types t on t.id = e.entity_type_id
  where l.user_id = (select auth.uid()) and l.status = 'logged' and l.occurred_precision = 'day'
    and l.occurred_on < p_day and to_char(l.occurred_on, 'MMDD') = to_char(p_day, 'MMDD')
    and case public.memory_kind(t.key)
      when 'always' then not exists (select 1 from public.profile_places h where h.user_id = l.user_id and e.id in (h.city_id, h.country_id))
      when 'special' then l.rating >= 9 or exists (select 1 from public.log_photos p where p.log_id = l.id)
        or exists (select 1 from public.log_companions c where c.log_id = l.id)
      else false end
$$;
