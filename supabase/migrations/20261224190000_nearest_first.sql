-- "Nearest first" on a list (Alex said yes, 23 Dec 2026). The spot comes with the question, rounded by the app, and is kept nowhere.
-- my_list_page() and my_long_list_page() as they are live, with one order and one answer (metres) more.
set local lock_timeout = '3s';

-- Changes the text of a function; stops when it isn't what this was written for.
create function pg_temp.swap(d text, was text, now text, times int) returns text language plpgsql as $$
declare n int := (length(d) - length(replace(d, was, ''))) / length(was);
begin
  if n <> times then raise exception 'Changed since: % times instead of %: %', n, times, was; end if;
  return replace(d, was, now);
end $$;

do $$
declare
  d text := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[])'::regprocedure);
begin
  d := pg_temp.swap(d, 'p_only bigint[] DEFAULT NULL::bigint[])', 'p_only bigint[] DEFAULT NULL::bigint[], p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)', 1);
  d := pg_temp.swap(d, 'with r as (select entity_id from public.my_reached_entities()),', 'with r as (select entity_id from public.my_reached_entities()),
  -- Where to measure from, only for the order "near".
  spot as (select case when p_sort = ''near'' and p_lat between -90 and 90 and p_lng between -180 and 180
    then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography end as g),', 1);
  d := pg_temp.swap(d, 'a.sort_key, a.year_num from', 'a.sort_key, a.year_num, a.lat, a.lng from', 2);
  d := pg_temp.swap(d, 'mine.last_at, mine.logged_year
    from (', 'mine.last_at, mine.logged_year,
           case when p_sort = ''near'' then extensions.st_setsrid(extensions.st_makepoint(lm.lng, lm.lat), 4326)::extensions.geography operator(extensions.<->) (select g from spot) end as metres
    from (', 1);
  d := pg_temp.swap(d, 'sort_name, entity_id
    limit', 'metres nulls last, sort_name, entity_id
    limit', 1);
  d := pg_temp.swap(d, 'sort_name, entity_id) from shown', 'metres nulls last, sort_name, entity_id) from shown', 1);
  d := pg_temp.swap(d, '''logged_year'', logged_year,', '''logged_year'', logged_year, ''metres'', round(metres),', 1);
  drop function public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[]);
  execute d;

  -- A very long list: the index on places finds the nearest without looking at all of them. A part of one can be on the
  -- other side of the world, so there everything in the part is measured, from the copies on the list.
  d := pg_get_functiondef('public.my_long_list_page(bigint,bigint,text,integer,integer,text,text)'::regprocedure);
  d := pg_temp.swap(d, 'p_q text DEFAULT NULL::text)', 'p_q text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)', 1);
  d := pg_temp.swap(d, 'p_sort, p_q, p_limit, p_offset);', 'p_sort, p_q, p_limit, p_offset, p_lat => p_lat, p_lng => p_lng);', 4);
  d := pg_temp.swap(d, 'p_offset, null, few);', 'p_offset, null, few, p_lat, p_lng);', 1);
  d := pg_temp.swap(d, 'p_offset, null, top || rest)', 'p_offset, null, top || rest, p_lat, p_lng)', 1);
  d := pg_temp.swap(d, 'p_sort not in (''logged'', ''az'', ''stars'') then', 'p_sort not in (''logged'', ''az'', ''stars'') and (p_sort <> ''near'' or p_lat is null or p_lng is null) then', 1);
  d := pg_temp.swap(d, 'if p_sort = ''stars'' then top := reached; end if;', 'if p_sort = ''stars'' then top := reached; end if;
  if p_sort = ''near'' and p_part is not null then
    top := array(select lm.entity_id from public.list_members lm
      where lm.list_id = p_list_id and not lm.excluded and lm.entity_id <> all (skip)
        and lm.entity_id in (select pc.entity_id from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part)
      order by extensions.st_setsrid(extensions.st_makepoint(lm.lng, lm.lat), 4326)::extensions.geography
        operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography nulls last, lm.sort_key, lm.entity_id limit want);
    reached := ''{}'';
  elsif p_sort = ''near'' then
    -- Ordered by distance alone, or the index is no use; a few more than wanted, so that equal distances still go by name.
    -- offset 0 keeps the test per thing: without it all 41,000 of McDonald''s are measured first.
    top := array(select x.id from (
      select e.id, e.sort_key, e.geog operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as far
      from public.entities e
      where e.geog is not null and e.id <> all (skip)
        and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded offset 0)
      order by e.geog operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography limit want + 20) x
      order by x.far, x.sort_key, x.id limit want);
    -- What you unticked on this list stands in its own place already.
    reached := ''{}'';
  end if;', 1);
  drop function public.my_long_list_page(bigint, bigint, text, integer, integer, text, text);
  execute d;
end $$;
revoke all on function public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision) from public;
grant execute on function public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision) to anon, authenticated;
revoke all on function public.my_long_list_page(bigint, bigint, text, integer, integer, text, text, double precision, double precision) from public;
grant execute on function public.my_long_list_page(bigint, bigint, text, integer, integer, text, text, double precision, double precision) to anon, authenticated;

-- Whether most things on a list have a spot: only then is there something to measure.
create or replace function public.list_basics(p_list bigint) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('total', coalesce((select z.members from public.list_sizes z where z.list_id = p_list), 0),
    'ranked', exists (select 1 from public.list_members m where m.list_id = p_list and not m.excluded and m.rank is not null))
  || (select jsonb_build_object('years', count(x.year_num) > count(*) / 2, 'placed', count(x.lat) > count(*) / 2) from (
      select m.year_num, m.lat from public.list_members m where m.list_id = p_list and not m.excluded limit 2000) x)
$$;
