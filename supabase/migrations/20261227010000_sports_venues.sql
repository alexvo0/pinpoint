-- The category is the sport, what you tick is a sports venue (Alex, 26 Dec 2026): Ascot is a sports venue on a list under
-- Horse racing, as an arena is one on a list under Basketball. The key stays 'stadium'.
set lock_timeout = '8s';

update public.entity_types set name = 'Sports venue', plural = 'venues', icon = coalesce(icon, 'Stadium'),
  words = 'stadiums, grounds, arenas, venues, sports venues' where key = 'stadium';

insert into public.entity_types (key, name, plural, heading, primitive, repeatable, status_labels, icon, hue, counted, words, used_for) values
  ('horse_racing', 'Horse racing', 'things', 'Horse racing', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'Horse', 'book', 'visited', 'horse racing, horses, races, racecourses', 'lists')
  on conflict (key) do nothing;
insert into public.entity_type_themes (entity_type_id, theme_id)
  select t.id, h.id from public.entity_types t cross join public.themes h where h.key = 'sports' and t.key = 'horse_racing' on conflict do nothing;

update public.lists l set category_id = t.id from public.entity_types t
  where l.slug = 'horse-racecourses' and l.owner_id is null and l.category_id is null and t.key = 'horse_racing';
-- A list that went live since 25 Dec has the look of its sport. These two are from before that.
update public.lists l set icon = coalesce(l.icon, t.icon), hue = coalesce(l.hue, t.hue) from public.entity_types t
  where t.id = l.category_id and l.owner_id is null and l.slug in ('horse-racecourses', 'football-stadiums');

-- The page of a list that waits also says which category it comes under.
do $do$
declare d text := pg_get_functiondef('public.admin_draft(bigint)'::regprocedure); o text := '''score'', d.about ->> ''score'',';
begin
  if strpos(d, o) = 0 then raise exception 'admin_draft() has changed, look at this step again'; end if;
  execute replace(d, o, o || ' ''under'', d.about ->> ''under'',');
end $do$;
