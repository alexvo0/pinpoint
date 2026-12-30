-- What friends see (Alex, 30 Dec 2026): lists and ticks, lists and how many but not which, or only pins.
-- It stands with how somebody arranged their profile, because others can read `profiles`. Friends never see less than everyone:
-- `profiles.show_lists` opens lists and counts to all, friends included.
alter table public.profile_layouts add column friends_see text not null default 'ticks' check (friends_see in ('ticks', 'counts', 'pins'));
comment on column public.profile_layouts.friends_see is 'What friends get: ticks (lists and which things), counts (lists and how many) or pins (only what is pinned).';

create function public.friends_see(p_user uuid) returns text
language sql stable security definer set search_path to '' as $$
  select coalesce((select x.friends_see from public.profile_layouts x where x.user_id = p_user), 'ticks')
$$;
revoke execute on function public.friends_see(uuid) from public, anon, authenticated;

create function pg_temp.put_in(f regprocedure, variadic pairs text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(f);
begin
  for i in 1 .. array_length(pairs, 1) by 2 loop
    if position(pairs[i] in d) = 0 then raise exception '% has changed: %', f, pairs[i]; end if;
    d := replace(d, pairs[i], pairs[i + 1]);
  end loop;
  execute d;
end $$;

-- What somebody ticked, for a friend: nothing private, and nothing that stands on a list they hide, however it was reached.
create function public.shown_things(p_user uuid) returns setof bigint
language sql stable security definer set search_path to '' as $$
  with hid as materialized (select u.list_id from public.user_list_settings u where u.user_id = p_user and u.progress_hidden)
  select r.id from (
    select distinct cc.ancestor_id as id
    from public.log_reach l
    join public.entities e on e.id = l.entity_id and e.status <> 'draft'
    join public.containment_closure cc on cc.descendant_id = e.id
    where l.user_id = p_user and l.status = 'logged' and l.visibility <> 'private'
      and not exists (select 1 from hid join public.list_members hm on hm.list_id = hid.list_id and hm.entity_id = l.entity_id and not hm.excluded offset 0)) r
  where not exists (select 1 from hid join public.list_members hm on hm.list_id = hid.list_id and hm.entity_id = r.id and not hm.excluded offset 0)
$$;
revoke execute on function public.shown_things(uuid) from public, anon, authenticated;

select pg_temp.put_in('public.compare_list(text, text, text, integer, integer)',
  $a$public.friend_state((select auth.uid()), p.id) = 'friends'$a$, $b$public.friend_state((select auth.uid()), p.id) = 'friends' and public.friends_see(p.id) = 'ticks'$b$,
  $a$public.ticked_things(who.id, false)$a$, $b$public.shown_things(who.id)$b$);

select pg_temp.put_in('public.friends_logs(timestamptz, bigint)',
  $a$(select auth.uid()) in (f.asker, f.asked)$a$,
  $b$(select auth.uid()) in (f.asker, f.asked)
      and public.friends_see(case when f.asker = (select auth.uid()) then f.asked else f.asker end) = 'ticks'$b$);

select pg_temp.put_in('public.my_friends_lists()',
  $a$(select auth.uid()) in (f.asker, f.asked)$a$, $b$(select auth.uid()) in (f.asker, f.asked) and nullif(public.friends_see(lf.user_id), 'pins') is not null$b$);

-- The page itself: `ticks` says whether its lists can be compared. The map says which countries, so friends get it only along with the ticks.
select pg_temp.put_in('public.profile_page(text, text)',
  $a$(p.show_lists or s.state = 'friends') and 'lists'$a$, $b$pl.friends_see, (p.show_lists or s.state = 'friends' and pl.friends_see <> 'pins') and 'lists'$b$,
  $a$pl.map_for in ('friends', 'public')$a$, $b$(pl.map_for = 'public' or pl.map_for = 'friends' and pl.friends_see = 'ticks')$b$,
  $a$'friends') as map_for) pl$a$, $b$'friends') as map_for, public.friends_see(p.id) as friends_see) pl$b$,
  $a$  mine as (
    select distinct$a$, $b$  -- What stands on a list they hide shows and counts nowhere, not even through another list.
  hid as materialized (
    select u.list_id from who join public.user_list_settings u on u.user_id = who.id and u.progress_hidden
  ),
  mine as (
    select distinct$b$,
  $a$public.on_friends_list(e.id, who.id))
  ),
  reached as ($a$, $b$public.on_friends_list(e.id, who.id))
    where not exists (select 1 from hid join public.list_members hm on hm.list_id = hid.list_id and hm.entity_id = e.id and not hm.excluded offset 0)
  ),
  reached as ($b$,
  $a$public.on_friends_list(e.id, who.id))) x
    join public.containment_closure cc on cc.descendant_id = x.entity_id$a$, $b$public.on_friends_list(e.id, who.id))
      where not exists (select 1 from hid join public.list_members hm on hm.list_id = hid.list_id and hm.entity_id = e.id and not hm.excluded offset 0)) x
    join public.containment_closure cc on cc.descendant_id = x.entity_id
    where not exists (select 1 from hid join public.list_members hm on hm.list_id = hid.list_id and hm.entity_id = cc.ancestor_id and not hm.excluded offset 0)$b$,
  $a$public.way_things((select id from who), y.way) t) w$a$, $b$public.way_things((select id from who), y.way) t
        where not exists (select 1 from hid join public.list_members hm on hm.list_id = hid.list_id and hm.entity_id = t.entity_id and not hm.excluded offset 0)) w$b$,
  $a$'open', who.open,$a$, $b$'open', who.open, 'ticks', who.open and who.state = 'friends' and who.friends_see = 'ticks',$b$);

-- A pinned stat says nothing about what is hidden either.
select pg_temp.put_in('public.facts_of(uuid, bigint, bigint, boolean, boolean)',
  $a$(not p_others or nullif(l.visibility, 'private') is not null)$a$, $b$(not p_others or nullif(l.visibility, 'private') is not null and not exists (
      select 1 from public.user_list_settings u join public.list_members hm on hm.list_id = u.list_id and hm.entity_id = coalesce(mg.surviving_id, l.entity_id) and not hm.excluded
      where u.user_id = p_user and u.progress_hidden offset 0))$b$,
  $a$(not p_others or nullif(k.visibility, 'private') is not null)$a$, $b$(not p_others or nullif(k.visibility, 'private') is not null and not exists (
        select 1 from public.user_list_settings u join public.list_members hm on hm.list_id = u.list_id and hm.entity_id = k.entity_id and not hm.excluded
        where u.user_id = p_user and u.progress_hidden offset 0))$b$,
  $a$and x.entity_id = r.entity_id)
      and (p_part$a$, $b$and x.entity_id = r.entity_id)
      and (not p_others or not exists (
        select 1 from public.user_list_settings u join public.list_members hm on hm.list_id = u.list_id and hm.entity_id = r.entity_id and not hm.excluded
        where u.user_id = p_user and u.progress_hidden offset 0))
      and (p_part$b$);

-- Everyone else gets lists and counts at most, never which, so no log of somebody else can be read.
drop policy "public or own logs readable" on public.logs;
create policy "own logs readable" on public.logs for select to anon, authenticated using (user_id = (select auth.uid()));
