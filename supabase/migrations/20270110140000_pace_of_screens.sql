-- How long somebody waits after a tap, measured on the phone itself: what the database counts (health_slips) says nothing
-- about the way there and back, or about what the phone needs to draw a page. Kept as numbers per day and kind of page only:
-- never who, which page or which phone.
create table public.health_pace (
  day date not null default current_date,
  area text not null check (area in ('open', 'home', 'explore', 'list', 'thing', 'profile', 'rest')),
  -- shown: something of the next page is there. ready: all of it is, and new.
  what text not null check (what in ('shown', 'ready')),
  -- Quicker than this many milliseconds.
  under integer not null, n integer not null default 0, primary key (day, area, what, under)
);
alter table public.health_pace enable row level security;
revoke all on public.health_pace from anon, authenticated;
comment on table public.health_pace is 'How long screens took after a tap, per day and kind of page, as numbers per step of time. Kept ninety days.';

-- Rows of [kind of page, shown, ready], a few taps together. Anybody can call it, as anybody can use the app, so it takes
-- little and stops at 20,000 a day.
create function public.note_pace(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 40 then return; end if;
  if (select coalesce(sum(n), 0) from public.health_pace where day = current_date) >= 20000 then return; end if;
  delete from public.health_pace where day < current_date - 90;
  insert into public.health_pace as h (area, what, under, n)
  select x.area, x.what, x.under, count(*) from (
    select r ->> 0 as area, w.what,
      (select min(s) from unnest(array[100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 60000]) s where s > (r ->> w.i)::numeric) as under
    from jsonb_array_elements(p) r cross join (values ('shown', 1), ('ready', 2)) w(what, i)
    -- A case, because the order of what stands between "and" isn't certain.
    where case when jsonb_typeof(r) <> 'array' or jsonb_typeof(r -> 1) is distinct from 'number' or jsonb_typeof(r -> w.i) is distinct from 'number' then false
      else r ->> 0 in ('open', 'home', 'explore', 'list', 'thing', 'profile', 'rest') and (r ->> w.i)::numeric between 0 and 59999 end) x
  group by 1, 2, 3 order by 1, 2, 3
  on conflict (day, area, what, under) do update set n = h.n + excluded.n;
end $$;

-- Of the last seven days, per kind of page: half was quicker than `half`, nine in ten than `most`.
create function public.admin_pace() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (
    with s as (
      select area, what, under, sum(n) as n from public.health_pace where day > current_date - 7 group by 1, 2, 3
    ), r as (
      select area, what, under, sum(n) over (partition by area, what order by under) as upto, sum(n) over (partition by area, what) as all_n from s
    ), p as (
      select area, what, max(all_n) as n, min(under) filter (where upto >= all_n * 0.5) as half, min(under) filter (where upto >= all_n * 0.9) as most from r group by 1, 2
    )
    select coalesce(jsonb_agg(jsonb_build_object('area', a.area, 'n', a.n, 'shown', a.half, 'ready', b.half, 'most', b.most)), '[]')
    from p a left join p b on b.area = a.area and b.what = 'ready' where a.what = 'shown');
end $$;
revoke all on function public.note_pace(jsonb), public.admin_pace() from public, anon, authenticated;
grant execute on function public.note_pace(jsonb) to anon, authenticated;
grant execute on function public.admin_pace() to authenticated;
