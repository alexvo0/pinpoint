-- Lists you do together (Alex, 28 Dec 2026): on a list whose maker switched it on, the people on it see who ticked what.
-- Following the same list says nothing about each other. Private logs never count here, and dates, notes and photos stay out.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

/* Since when it is done together. Empty: an ordinary list. */
alter table public.lists add column together_at timestamptz;
/* Whether the others on such a list see your ticks. Empty: you were not asked yet, so they don't. */
alter table public.user_list_settings add column ticks_shown boolean;

-- Who is on it, how many each of them has, and who ticked these things. Null when it is not done together, or not by you.
create function public.my_together(p_list bigint, p_things bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with l as (
    select x.id, x.owner_id from public.lists x where x.id = p_list and x.together_at is not null and x.taken_down_at is null
      and (x.owner_id = (select auth.uid()) or x.owner_id is not null and exists (select 1 from public.list_people p where p.list_id = x.id and p.user_id = (select auth.uid())))
  ), who as (
    select w.id, w.joined, s.ticks_shown as shown from (
      select l.owner_id as id, '-infinity'::timestamptz as joined from l
      union all (select p.user_id, p.joined_at from l join public.list_people p on p.list_id = l.id where p.user_id <> l.owner_id order by p.user_id <> (select auth.uid()), p.joined_at limit 50)) w
    left join public.user_list_settings s on s.list_id = p_list and s.user_id = w.id
  ), hit as materialized (
    select w.id, m.entity_id from who w
    cross join lateral (
      select t.id as thing from public.ticked_things(w.id, false) t(id)
      -- Words somebody typed are a draft, which only the people on the list know.
      union select g.entity_id from public.logs g join public.entities e on e.id = g.entity_id and e.status = 'draft'
        where g.user_id = w.id and g.status = 'logged' and g.visibility <> 'private') t
    join public.list_members m on m.list_id = p_list and m.entity_id = t.thing and not m.excluded
    where w.shown and w.id <> (select auth.uid())
      and not exists (select 1 from public.list_tick_exceptions x where x.user_id = w.id and x.list_id = p_list and x.entity_id = m.entity_id)
  )
  select jsonb_build_object(
    'shown', (select shown from who where id = (select auth.uid())),
    'people', (select jsonb_agg(jsonb_build_object('id', w.id, 'username', f.username, 'name', coalesce(nullif(f.display_name, ''), f.username, 'Somebody'), 'avatar', f.avatar_url,
        'mine', w.id = (select auth.uid()), 'done', case when w.shown and w.id <> (select auth.uid()) then (select count(*) from hit h where h.id = w.id) end) order by w.joined, w.id)
      from who w join public.profiles f on f.id = w.id),
    'ticks', (select coalesce(jsonb_object_agg(x.entity_id, x.ids), '{}') from (select h.entity_id, jsonb_agg(h.id) as ids from hit h where h.entity_id = any (p_things) group by 1) x))
  from l
$$;

-- Its maker switches it on or off. Everybody on it may add and change things from then on; who was there before is asked first
-- whether the others may see their ticks.
create function public.my_do_together(p_list bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  l := public.own_list(p_list);
  if l.taken_down_at is not null then raise exception 'We took this list out of sight, so you cannot share it'; end if;
  if (l.together_at is not null) = coalesce(p_on, false) then return; end if;
  update public.lists set together_at = case when p_on then now() end where id = p_list;
  if p_on then
    insert into public.user_list_settings (user_id, list_id, ticks_shown) values (l.owner_id, p_list, true)
      on conflict (user_id, list_id) do update set ticks_shown = coalesce(public.user_list_settings.ticks_shown, true);
    update public.list_people set can_add = true where list_id = p_list and user_id in (select user_id from public.list_people where list_id = p_list order by not can_add, joined_at limit 50);
  end if;
end $$;

-- Who comes in through the link has read that the others see their ticks, and may change things at once.
select pg_temp.put_in('public.join_shared(text)', 'values (l.id, v_me, false) on conflict do nothing;',
  'values (l.id, v_me, l.together_at is not null and (select count(*) from public.list_people where list_id = l.id and can_add) < 50) on conflict do nothing;
  if l.together_at is not null and v_new then
    insert into public.user_list_settings (user_id, list_id, ticks_shown) values (v_me, l.id, true)
      on conflict (user_id, list_id) do update set ticks_shown = coalesce(public.user_list_settings.ticks_shown, true);
  end if;');
-- A friend the maker asked gets the question on the list itself.
select pg_temp.put_in('public.my_ask_friends(bigint,text[])', 'select p_list, u, false from unnest(v_ids) u on conflict',
  'select p_list, u, l.together_at is not null and (select count(*) from public.list_people where list_id = p_list and can_add) + cardinality(v_ids) <= 50 from unnest(v_ids) u on conflict');
select pg_temp.put_in('public.shared_list(text)', '''mine'', l.owner_id is not distinct from auth.uid(),', '''together'', l.together_at is not null, ''mine'', l.owner_id is not distinct from auth.uid(),');
select pg_temp.put_in('public.my_own_list(bigint,text,integer,integer)', '''friends'', l.for_friends,', '''friends'', l.for_friends, ''together'', l.together_at is not null,');

-- Who leaves is asked again when they come back.
create function public.left_together() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.user_list_settings set ticks_shown = null where user_id = old.user_id and list_id = old.list_id and ticks_shown is not null
    and not exists (select 1 from public.lists l where l.id = old.list_id and l.owner_id = old.user_id);
  return null;
end $$;
create trigger left_together after delete on public.list_people for each row execute function public.left_together();

revoke all on function public.my_together(bigint, bigint[]), public.my_do_together(bigint, boolean), public.left_together() from public, anon, authenticated;
grant execute on function public.my_together(bigint, bigint[]), public.my_do_together(bigint, boolean) to authenticated;
