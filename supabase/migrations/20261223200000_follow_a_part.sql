set lock_timeout = '8s';
-- Following a part of a list on its own (Alex, 23 Dec 2026): "Sometimes they will only want to follow the part rather than
-- the whole list. For some lists that is silly (like countries)." A follow stays one row per list. With `whole` off, only
-- the parts chosen in list_part_choices are followed, and what the app says about that list counts those parts together.
alter table public.list_follows add column whole boolean not null default true;
comment on column public.list_follows.whole is 'Off: only the parts in list_part_choices (shown) are followed. Home shows one part as a row of its own, several below one row of their list.';

-- What Follow does on a list. Empty: it goes by how long the list is, see list_follow_mode().
alter table public.lists add column follow_mode text check (follow_mode in ('whole', 'both', 'part'));
comment on column public.lists.follow_mode is 'whole = only the whole list, both = whole or a part, part = asks which part first. Empty: up to 250 things whole, over 4,000 part, else both.';
alter table public.lists add column follow_parts text[] check (follow_parts <@ array['continent', 'country', 'city']);
comment on column public.lists.follow_parts is 'Kinds of parts people can follow. Empty: all of them.';

create function public.list_follow_mode(p_list bigint) returns text
language sql stable set search_path = '' as $$
  select case
    -- A list that only some people see, or that its maker took back, has no parts of its own to follow.
    when l.visibility = 'private' or l.left_at is not null then 'whole'
    else coalesce(l.follow_mode, case when coalesce(z.members, 0) <= 250 then 'whole' when z.members <= 4000 then 'both' else 'part' end) end
  from public.lists l left join public.list_sizes z on z.list_id = l.id
  where l.id = p_list
$$;
revoke all on function public.list_follow_mode(bigint) from public;
grant execute on function public.list_follow_mode(bigint) to anon, authenticated;

-- The parts of a list somebody can follow: of an allowed kind, at least 10 things, and not the whole list.
create function public.list_follow_parts(p_list bigint)
returns table(part_id bigint, name text, name_key text, kind text, code text, members integer)
language sql stable set search_path = '' as $$
  select e.id, e.canonical_name, e.name_key, k.kind, case when k.kind = 'country' then e.natural_key end, c.members
  from public.lists l
  join public.list_sizes z on z.list_id = l.id
  join public.list_place_counts c on c.list_id = l.id and c.members >= 10 and c.members < z.members
  join public.entities e on e.id = c.place_id
  join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
  cross join lateral (select case t.key when 'territory' then 'country' else t.key end as kind) k
  where l.id = p_list and (l.follow_parts is null or k.kind = any (l.follow_parts)) and public.list_follow_mode(l.id) <> 'whole'
$$;
revoke all on function public.list_follow_parts(bigint) from public;
grant execute on function public.list_follow_parts(bigint) to anon, authenticated;

-- What the panel "What do you follow?" shows: what you follow now, and a few parts that fit you. The part you are looking at
-- comes first, then what you follow, then the cities and countries where you logged most, the country you are in, and the
-- continents. With words, the parts with that name instead.
create function public.my_follow_choices(p_list bigint, p_part bigint default null, p_country text default null, p_q text default null)
returns jsonb
language sql stable set search_path = '' as $$
  with ok as materialized (select * from public.list_follow_parts(p_list)),
  f as (select whole from public.list_follows where user_id = (select auth.uid()) and list_id = p_list),
  chosen as (
    select c.part_id from public.list_part_choices c, f
    where not f.whole and c.user_id = (select auth.uid()) and c.list_id = p_list and c.shown
  ),
  word as (select replace(replace(public.f_unaccent(trim(p_q)), '%', ''), '_', '') as w),
  mine as (
    select cc.ancestor_id as part_id, count(distinct l.entity_id) as n
    from public.logs l
    join public.containment_closure cc on cc.descendant_id = l.entity_id and cc.kind = 'geographic' and cc.depth > 0
    where l.user_id = (select auth.uid()) and l.status = 'logged' and p_q is null
    group by 1
  ),
  most as (
    select ok.part_id, row_number() over (partition by ok.kind order by m.n desc, ok.members desc, ok.part_id) as nr
    from mine m join ok using (part_id) where m.n > 1 and ok.kind <> 'continent'
  ),
  pick as (
    select ok.*, case
        when p_q is not null then case when ok.name_key like (select w from word) || '%' then 0 else 1 end
        when ok.part_id = p_part then 0
        when ok.part_id in (select part_id from chosen) then 1
        when ok.part_id in (select part_id from most where nr <= 2) then case ok.kind when 'city' then 2 else 3 end
        when ok.code = upper(p_country) then 3
        when ok.kind = 'continent' then 4 end as o
    from ok
    where p_q is null or length((select w from word)) > 1 and ok.name_key like '%' || (select w from word) || '%'
  ),
  -- A part you follow that is not on offer any more still shows, so that you can take it off.
  gone as (
    select e.id as part_id, e.canonical_name as name, case when t.key in ('country', 'territory') then e.natural_key end as code, n.members
    from chosen c join public.entities e on e.id = c.part_id join public.entity_types t on t.id = e.entity_type_id
    join public.list_place_counts n on n.list_id = p_list and n.place_id = c.part_id
    where p_q is null and c.part_id not in (select part_id from ok)
  ),
  shown as (
    select part_id, name, code, members, o, row_number() over (order by o, members desc, name) as nr from pick where o is not null
  )
  select jsonb_build_object(
    'mode', case when exists (select 1 from ok) then public.list_follow_mode(p_list) else 'whole' end,
    'total', (select members from public.list_sizes where list_id = p_list),
    'followed', exists (select 1 from f), 'whole', coalesce((select whole from f), false),
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.part_id::text, 'name', x.name, 'code', x.code, 'total', x.members,
        'on', x.part_id in (select part_id from chosen), 'near', x.o < 4) order by x.o, x.nr)
      from (select part_id, name, code, members, o, nr from shown where nr <= case when p_q is null then 6 else 20 end or o = 1 and p_q is null
            union all select part_id, name, code, members, 1, 0 from gone) x), '[]'))
$$;
revoke all on function public.my_follow_choices(bigint, bigint, text, text) from public, anon;
grant execute on function public.my_follow_choices(bigint, bigint, text, text) to authenticated;

-- Follow the whole list, or only these parts of it. No parts and not the whole list: stop following.
create function public.my_follow(p_list bigint, p_whole boolean, p_parts bigint[] default '{}', p_position integer default null) returns void
language plpgsql set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_parts bigint[];
begin
  if v_me is null then raise exception 'Sign in first'; end if;
  if not p_whole then
    -- What you follow already may stay, also when it could not be chosen any more.
    select coalesce(array_agg(distinct x), '{}') into v_parts from unnest(p_parts) x
    where x in (select part_id from public.list_follow_parts(p_list))
      or exists (select 1 from public.list_part_choices c where c.user_id = v_me and c.list_id = p_list and c.part_id = x and c.shown);
    if cardinality(v_parts) = 0 then
      if cardinality(p_parts) > 0 then raise exception 'That part can''t be followed on its own'; end if;
      delete from public.list_follows where user_id = v_me and list_id = p_list;
      return;
    end if;
    delete from public.list_part_choices where user_id = v_me and list_id = p_list and shown and part_id <> all (v_parts);
    insert into public.list_part_choices (user_id, list_id, part_id, shown) select v_me, p_list, x, true from unnest(v_parts) x
      on conflict (user_id, list_id, part_id) do update set shown = true, chosen_at = now() where not list_part_choices.shown;
  end if;
  insert into public.list_follows (user_id, list_id, whole, position)
    values (v_me, p_list, p_whole, coalesce(p_position, (select max(position) + 1 from public.list_follows where user_id = v_me), 0))
    on conflict (user_id, list_id) do update set whole = excluded.whole;
end $$;
revoke all on function public.my_follow(bigint, boolean, bigint[], integer) from public, anon;
grant execute on function public.my_follow(bigint, boolean, bigint[], integer) to authenticated;

-- One part on or off, as a long press does. On a list you follow whole it is the line below it on Home. Otherwise it is what
-- you follow, and taking off the last one stops it. Gives back what undoing needs: the place the list had on Home.
create function public.my_follow_part(p_list bigint, p_part bigint, p_on boolean, p_position integer default null) returns jsonb
language plpgsql set search_path = '' as $$
declare v_me uuid := (select auth.uid()); f public.list_follows; v_parts bigint[];
begin
  if v_me is null then raise exception 'Sign in first'; end if;
  select * into f from public.list_follows where user_id = v_me and list_id = p_list;
  if f.whole then
    if p_on and not exists (select 1 from public.list_part_choices where user_id = v_me and list_id = p_list and part_id = p_part)
        and not exists (select 1 from public.list_follow_parts(p_list) x where x.part_id = p_part) then
      raise exception 'That part can''t be followed on its own';
    end if;
    insert into public.list_part_choices (user_id, list_id, part_id, shown) values (v_me, p_list, p_part, p_on)
      on conflict (user_id, list_id, part_id) do update set shown = excluded.shown, chosen_at = now();
  else
    select coalesce(array_agg(part_id), '{}') into v_parts from public.list_part_choices
      where user_id = v_me and list_id = p_list and shown and part_id <> p_part and f.list_id is not null;
    perform public.my_follow(p_list, false, case when p_on then v_parts || p_part else v_parts end, p_position);
  end if;
  return jsonb_build_object('position', f.position, 'whole', coalesce(f.whole, false));
end $$;
revoke all on function public.my_follow_part(bigint, bigint, boolean, integer) from public, anon;
grant execute on function public.my_follow_part(bigint, bigint, boolean, integer) to authenticated;

-- What you follow, counted: the whole list, or your parts of it together (a thing in two of them counts once).
create or replace function public.my_followed_progress()
returns table(list_id bigint, done integer, total integer)
language sql stable set search_path to ''
as $$
  with f as materialized (select x.list_id, x.whole from public.list_follows x where x.user_id = (select auth.uid())),
  part as materialized (
    select c.list_id, c.part_id from public.list_part_choices c join f on f.list_id = c.list_id and not f.whole
    where c.user_id = (select auth.uid()) and c.shown
  ),
  hit as (
    select p.list_id, count(distinct pc.entity_id)::int as n
    from public.my_reached_entities() r
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id offset 0) pc
    join part p on p.list_id = pc.list_id and p.part_id = pc.place_id
    join public.list_members lm on lm.list_id = pc.list_id and lm.entity_id = pc.entity_id and not lm.excluded
    where not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = pc.list_id and x.entity_id = pc.entity_id)
    group by 1
  ),
  -- One part has its size ready; only several have to be read together.
  size as (
    select p.list_id, case when count(*) = 1 then (select c.members from public.list_place_counts c where c.list_id = p.list_id and c.place_id = min(p.part_id))
      else (select count(distinct m.entity_id)::int from public.list_member_places m join public.list_members lm on lm.list_id = m.list_id and lm.entity_id = m.entity_id and not lm.excluded
            where m.list_id = p.list_id and m.place_id = any (array_agg(p.part_id))) end as members
    from part p group by p.list_id
  )
  select p.list_id, p.done, p.total from public.my_lists_progress_in_parts(array(select f.list_id from f where f.whole)) p
  union all
  select s.list_id, coalesce(h.n, 0), s.members from size s left join hit h on h.list_id = s.list_id where s.members > 0
$$;

create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $do$ begin
  -- Lines come by themselves only below a list you follow whole, and only where parts make sense. What you chose stays.
  perform pg_temp.patch('public.my_list_lines(bigint[])', 'on z.list_id = h.list_id and c.members < z.members
  )', 'on z.list_id = h.list_id and c.members < z.members
    where h.list_id in (select x from unnest(p_list_ids) x where public.list_follow_mode(x) <> ''whole''
      and not exists (select 1 from public.list_follows f where f.user_id = (select auth.uid()) and f.list_id = x and not f.whole))
  )');

  -- A profile counts what the person follows.
  perform pg_temp.patch('public.profile_page(text)', 'f.position, f.followed_at, s.pin_position', 'f.position, f.followed_at, s.pin_position, f.whole,
      case when not f.whole then array(select c.part_id from public.list_part_choices c where c.user_id = who.id and c.list_id = l.id and c.shown) end as parts');
  perform pg_temp.patch('public.profile_page(text)', 'join public.list_members lm on lm.list_id = sh.id and not lm.excluded',
    'join public.list_members lm on lm.list_id = sh.id and not lm.excluded
      and (sh.whole or exists (select 1 from public.list_member_places mp
                               where mp.list_id = sh.id and mp.entity_id = lm.entity_id and mp.place_id = any (sh.parts)))');
  perform pg_temp.patch('public.profile_page(text)', '''pin'', sh.pin_position,',
    '''pin'', sh.pin_position, ''parts'', (select jsonb_agg(e.canonical_name order by e.canonical_name) from public.entities e where e.id = any (sh.parts)),');

  -- The back-end: what people can follow.
  perform pg_temp.patch('public.admin_save_list(bigint,jsonb)', '''based_on_url'', ''themes'')', '''based_on_url'', ''themes'', ''follow_mode'', ''follow_parts'')');
  perform pg_temp.patch('public.admin_save_list(bigint,jsonb)', 'if v_changed = ''{}'' then return null; end if;', 'if v_changed = ''{}'' then return null; end if;
  if v_changed ->> ''follow_mode'' not in (''whole'', ''both'', ''part'') then raise exception ''Unknown choice''; end if;
  if jsonb_typeof(v_changed -> ''follow_parts'') = ''array'' and not v_changed -> ''follow_parts'' <@ ''["continent", "country", "city"]'' then raise exception ''Unknown kind of part''; end if;');
  perform pg_temp.patch('public.admin_save_list(bigint,jsonb)', '    maker_org_id = case', '    follow_mode = case when v_changed ? ''follow_mode'' then v_changed ->> ''follow_mode'' else follow_mode end,
    follow_parts = case when not v_changed ? ''follow_parts'' then follow_parts when jsonb_typeof(v_changed -> ''follow_parts'') = ''array''
      then array(select jsonb_array_elements_text(v_changed -> ''follow_parts'')) end,
    maker_org_id = case');
  perform pg_temp.patch('public.admin_list(bigint,text,text,int,int)', '''default_order'', l.default_order,', '''default_order'', l.default_order, ''follow_mode'', l.follow_mode, ''follow_parts'', to_jsonb(l.follow_parts),');
end $do$;
drop function pg_temp.patch(regprocedure, text, text);
