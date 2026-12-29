-- Only the homes of a sport stand on its list (Alex, 29 Dec 2026): Twickenham does, Old Trafford, with a match of rugby now and
-- then, does not. Who saw rugby there adds it: it is on the list and counts for them, and for nobody else.
set lock_timeout = '8s';

-- A row of a venue that only hosts the sort of a list: off the list (`excluded`), but "What did you see?" offers it there.
alter table public.list_members add column hosts boolean not null default false;
comment on column public.list_members.hosts is 'Hosts what this list is about now and then, without being on it. Who saw that there has it on their own list (list_waiting, how = host).';
create index list_members_hosts_idx on public.list_members (entity_id) where hosts;
create index list_members_hosts_of_idx on public.list_members (list_id) where hosts;
-- Lists of venues that work this way. A list gets it when it goes live from the back-end.
alter table public.lists add column takes_hosts boolean not null default false;
comment on column public.lists.takes_hosts is 'Holds the homes of a sport; any other venue is added by who saw it there, for themselves only.';
alter table public.list_draft_things add column hosts boolean not null default false;
alter table public.list_draft_things drop constraint list_draft_things_change_check;
alter table public.list_draft_things add constraint list_draft_things_change_check check (change in ('new', 'changed', 'gone', 'aside'));

-- host: they said they saw it there. kept: the venue left the list and they had logged it, so it stays on theirs.
alter table public.list_waiting drop constraint list_waiting_how_check;
alter table public.list_waiting add constraint list_waiting_how_check check (how in ('source', 'map', 'here', 'pin', 'address', 'file', 'host', 'kept'));

-- The last one who had it on their list is gone, or their account: off again. Pinned is something the back-end decided on.
create function public.host_left() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.list_waiting w where w.list_id = old.list_id and w.entity_id = old.entity_id) then return null; end if;
  update public.list_members set excluded = true where list_id = old.list_id and entity_id = old.entity_id and hosts and not excluded;
  delete from public.list_members where list_id = old.list_id and entity_id = old.entity_id and not hosts and not pinned;
  return null;
end $$;
create trigger list_waiting_host_left after delete on public.list_waiting for each row when (old.how in ('host', 'kept')) execute function public.host_left();

-- What somebody saw at each visit: their own answer, or a concert or musical that names this venue. Null: they didn't say.
create function public.saw_at(p_user uuid, p_things bigint[]) returns table (entity_id bigint, saw text[])
language sql stable security definer set search_path = '' as $$
  select r.entity_id, case when r.linked then case t.key when 'artist' then array['artist'] when 'musical' then array['musical'] end
    when jsonb_typeof(l.fields -> 'saw') = 'array' and l.fields -> 'saw' <> '[]' then array(select jsonb_array_elements_text(l.fields -> 'saw')) end
  from public.log_reach r join public.logs l on l.id = r.log_id
  join public.entities e on e.id = r.thing_id join public.entity_types t on t.id = e.entity_type_id
  where r.user_id = p_user and r.status = 'logged' and r.entity_id = any (p_things)
$$;

-- Puts venues on somebody's own list of a sport because they saw it there, and takes them off when they don't say so any more.
create function public.settle_hosts(p_user uuid, p_things bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_lists bigint[]; v_ids bigint[]; v_off bigint[]; v_on bigint[];
begin
  -- Where the list has none of its own, and it isn't a place they added that waits for the back-end.
  select array_agg(x.list_id), array_agg(x.entity_id) into v_lists, v_ids from (
    select distinct l.id as list_id, a.entity_id from public.saw_at(p_user, p_things) a
    join public.venue_lists() v on v.category = any (a.saw)
    join public.lists l on l.id = v.list_id and l.takes_hosts and l.visibility = 'public'
    join public.entities e on e.id = a.entity_id and e.status in ('active', 'unchecked')
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('stadium', 'wonder')
    where not exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = a.entity_id and not m.excluded
        and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id))
      and not exists (select 1 from public.list_waiting w where w.list_id = l.id and w.entity_id = a.entity_id and w.user_id = p_user and w.how not in ('host', 'kept'))) x;
  with gone as (delete from public.list_waiting w where w.user_id = p_user and w.entity_id = any (p_things)
      and case w.how when 'host' then not exists (select 1 from unnest(v_lists, v_ids) h(list_id, entity_id) where h.list_id = w.list_id and h.entity_id = w.entity_id)
        when 'kept' then not exists (select 1 from public.log_reach r where r.user_id = p_user and r.entity_id = w.entity_id and r.status = 'logged' offset 0) end
    returning w.entity_id)
  select array_agg(entity_id) into v_off from gone;
  -- This row goes first, so nothing counts the member for everybody.
  with came as (insert into public.list_waiting (list_id, entity_id, user_id, how, key)
      select h.list_id, h.entity_id, p_user, 'host', gen_random_uuid() from unnest(v_lists, v_ids) h(list_id, entity_id) on conflict (list_id, entity_id, user_id) do nothing returning entity_id)
  select array_agg(entity_id) into v_on from came;
  if v_on is not null then
    insert into public.list_members as m (list_id, entity_id) select h.list_id, h.entity_id from unnest(v_lists, v_ids) h(list_id, entity_id)
      on conflict (list_id, entity_id) do update set excluded = false, hosts = true where m.excluded;
  end if;
  if v_on is not null or v_off is not null then perform public.refresh_entities(coalesce(v_on, '{}') || coalesce(v_off, '{}')); end if;
end $$;

create or replace function public.settle_saw(p_user uuid, p_things bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.settle_hosts(p_user, p_things);
  delete from public.list_tick_exceptions x where x.user_id = p_user and x.entity_id = any (p_things) and x.by_rule;
  insert into public.list_tick_exceptions (user_id, list_id, entity_id, by_rule)
    select p_user, s.list_id, s.entity_id, true from (
      select v.list_id, m.entity_id, v.category from unnest(p_things) i(id)
      cross join lateral (select lm.list_id, lm.entity_id from public.list_members lm where lm.entity_id = i.id and not lm.excluded offset 0) m
      join public.venue_lists() v on v.list_id = m.list_id) s
    join public.saw_at(p_user, p_things) a on a.entity_id = s.entity_id
    group by s.list_id, s.entity_id, s.category
    having bool_and(a.saw is not null and s.category <> all (a.saw))
    on conflict do nothing;
end $$;

-- What happens at these places: the lists they are on, those they only host now and then behind them. A definer, because the
-- row rules hide the row while it is on the list of somebody else.
create or replace function public.venue_uses(p_ids bigint[]) returns table (entity_id bigint, uses text[])
language sql stable security definer set search_path = '' as $$
  select x.entity_id, array_agg(x.category order by x.home desc, x.size desc, x.category) from (
    select m.entity_id, v.category, bool_or(not m.hosts) as home, max(z.members) as size
    from unnest(p_ids) i(id)
    cross join lateral (select lm.list_id, lm.entity_id, lm.hosts from public.list_members lm where lm.entity_id = i.id and (not lm.excluded or lm.hosts) offset 0) m
    join public.venue_lists() v on v.list_id = m.list_id
    join public.lists l on l.id = m.list_id and l.visibility = 'public'
    left join public.list_sizes z on z.list_id = m.list_id
    where m.hosts or (m.list_id, m.entity_id) not in (select w.list_id, w.entity_id from public.waiting_for_others() w)
    group by 1, 2) x
  group by x.entity_id
$$;

-- A list gets its homes from the back-end: whoever had one as a guest has it as everybody does now.
create function public.make_homes(p_list bigint, p_things bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.list_waiting where list_id = p_list and entity_id = any (p_things) and how in ('host', 'kept');
  update public.list_members set hosts = false where list_id = p_list and entity_id = any (p_things) and hosts;
end $$;
-- And the other way: off the list, still on that of who logged it and on whose list it counts now.
create function public.make_hosts(p_list bigint, p_things bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.list_waiting (list_id, entity_id, user_id, how, key)
    select p_list, x.id, x.user_id, 'kept', gen_random_uuid() from (
      select distinct i.id, r.user_id from unnest(p_things) i(id) join lateral (select g.user_id from public.log_reach g where g.entity_id = i.id and g.status = 'logged' offset 0) r on true) x
    where not exists (select 1 from public.list_tick_exceptions e where e.list_id = p_list and e.entity_id = x.id and e.user_id = x.user_id)
    on conflict do nothing;
  update public.list_members m set hosts = true, pinned = false,
      excluded = not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)
    where m.list_id = p_list and m.entity_id = any (p_things);
  perform public.refresh_entities(p_things);
  perform public.count_list_sizes(array[p_list]);
end $$;

-- Other venues with these words, to add to a list of venues: where we know of a match first, then the best match of the name.
create function public.my_hosts_to_add(p_list bigint, p_q text, p_limit int default 8) returns jsonb
language sql stable set search_path = '' as $$
  with l as (select x.id, v.category from public.lists x join public.venue_lists() v on v.list_id = x.id where x.id = p_list and x.takes_hosts and x.visibility = 'public' limit 1),
  found as materialized (
    select c.id from l cross join lateral public.search_candidates(p_q) c(id)
    -- "Milan" finds San Siro too: who is known to play there now and then, by the city or country.
    union
    select m.entity_id from l join public.list_members m on m.list_id = l.id and m.hosts
    where exists (select 1 from public.containment_edges g join public.entities c on c.id = g.parent_id
      where g.child_id = m.entity_id and g.kind = 'geographic' and c.name_key = public.f_unaccent(trim(p_q)))),
  one as (
    select e.id, e.canonical_name, e.slug, e.attributes, t.key,
      exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = e.id and m.hosts) as hosts,
      -- For a sport another sport's ground goes before a jazz club, for concerts it makes no difference.
      l.category <> 'artist' and exists (select 1 from public.list_members m join public.venue_lists() v on v.list_id = m.list_id and v.category not in ('artist', 'musical') where m.entity_id = e.id) as ground,
      e.name_key like public.f_unaccent(trim(p_q)) || '%' as begins
    from l cross join found f join public.entities e on e.id = f.id and e.status in ('active', 'unchecked')
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('stadium', 'wonder')
    where (t.key = 'stadium' or exists (select 1 from public.list_members m join public.venue_lists() v on v.list_id = m.list_id where m.entity_id = e.id and not m.excluded))
      and not exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = e.id and not m.excluded))
  -- As the rows of my_list_page().
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id::text, 'name', x.canonical_name, 'slug', x.slug, 'type', x.key, 'rank', null, 'done', false, 'wished', false, 'rating', null, 'year', null,
      'logged', exists (select 1 from public.logs g where g.user_id = (select auth.uid()) and g.entity_id = x.id and g.status = 'logged'),
      'closed', x.attributes ->> 'closed', 'reopens', x.attributes ->> 'reopens', 'hosts', x.hosts, 'country', tc -> 0 ->> 'code',
      'place', concat_ws(', ', (select c.canonical_name from public.containment_edges g join public.entities c on c.id = g.parent_id join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
        where g.child_id = x.id and g.kind = 'geographic' limit 1), tc -> 0 ->> 'name')) order by x.hosts desc, x.ground desc, x.begins desc, length(x.canonical_name), x.id), '[]')
  from (select * from one order by hosts desc, ground desc, begins desc, length(canonical_name), id limit least(greatest(p_limit, 1), 20)) x cross join lateral (select public.thing_countries(x.id) as tc) y
$$;

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- A log that says what they saw, or names a venue, can bring that venue to a list it isn't on.
select pg_temp.put_in('public.log_settle_saw()', 'or exists (select 1 from public.list_tick_exceptions e where e.entity_id = i.x and e.by_rule);',
  'or exists (select 1 from public.list_tick_exceptions e where e.entity_id = i.x and e.by_rule)
      or exists (select 1 from public.list_waiting w where w.entity_id = i.x and w.how in (''host'', ''kept''))
      or (tg_op <> ''DELETE'' and new.fields ?| array[''saw'', ''venue'']);');
select pg_temp.put_in('public.merge_into(bigint,bigint)', 'insert into public.list_members (list_id, entity_id, ordinal, rank, pinned, excluded, valid_from, valid_to, note)
      select list_id, b.id, ordinal, rank, pinned, excluded, valid_from, valid_to, note from public.list_members where entity_id = a.id',
  'insert into public.list_members (list_id, entity_id, ordinal, rank, pinned, excluded, hosts, valid_from, valid_to, note)
      select m.list_id, b.id, m.ordinal, m.rank, m.pinned, m.excluded or m.hosts, m.hosts, m.valid_from, m.valid_to, m.note from public.list_members m where m.entity_id = a.id
        and (m.hosts or not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = a.id and w.how in (''host'', ''kept'')))');
-- These are nobody's missing places: the back-end isn't asked, and they are not thrown away with those.
select pg_temp.put_in('public.my_delete_account()', 'where w.user_id = me and m.list_id = w.list_id', 'where w.user_id = me and w.how not in (''host'', ''kept'') and m.list_id = w.list_id');
select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', 'where w.user_id = me and w.created_at', 'where w.user_id = me and w.how not in (''host'', ''kept'') and w.created_at');
select pg_temp.put_in('public.admin_missing()', 'from public.list_waiting w join public.entities e on e.id = w.entity_id and e.geog is not null
      where exists', 'from (select * from public.list_waiting z where z.how not in (''host'', ''kept'')) w join public.entities e on e.id = w.entity_id and e.geog is not null
      where exists');
select pg_temp.put_in('public.admin_list_add(bigint,jsonb)', 'select coalesce(jsonb_agg(entity_id), ''[]'') into v_before', 'perform public.make_homes(p_list, v_ids);
  select coalesce(jsonb_agg(entity_id), ''[]'') into v_before');

-- A file brought into a list of venues says what they saw there, for what isn't a home of it.
select pg_temp.put_in('public.my_import(uuid,bigint,jsonb,text,bigint[])', '  -- Following it already changes nothing.', '  if l.takes_hosts then
    update public.logs g set fields = g.fields || jsonb_build_object(''saw'', jsonb_build_array(v.category)) from public.venue_lists() v, public.entities e join public.entity_types k on k.id = e.entity_type_id
      where v.list_id = l.id and g.user_id = me and g.entity_id = any (v_ids) and g.status = ''logged'' and g.updated_at = now() and not g.fields ? ''saw''
        and e.id = g.entity_id and k.key in (''stadium'', ''wonder'')
        and not exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = g.entity_id and not m.excluded);
  end if;
  -- Following it already changes nothing.');

-- The back-end: a new list brings its guests along, an update can set a venue aside.
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', 'update public.list_drafts set status = ''going'' where id = p_id;', 'update public.list_drafts set status = ''going'' where id = p_id;
  if (d.about ->> ''takes_hosts'')::boolean then
    -- What the list says of itself goes along, unless somebody changed it by hand.
    update public.lists l set takes_hosts = true,
      description = case when l.description in (select x.about ->> ''description'' from public.list_drafts x where x.list_id = l.id and x.id <> p_id) then coalesce(d.about ->> ''description'', l.description) else l.description end
    where not l.takes_hosts and l.id = (select x.list_id from public.list_drafts x where x.id = p_id); end if;');
select pg_temp.put_in('public.draft_place(public.list_drafts,integer)', 'insert into public.list_members (list_id, entity_id, rank) select d.list_id, eid, min(rank) from draft_now group by eid on conflict do nothing;',
  'perform public.make_homes(d.list_id, array(select eid from draft_now where not hosts));
  insert into public.list_members as m (list_id, entity_id, rank, excluded, hosts) select d.list_id, eid, min(rank), bool_and(hosts), bool_and(hosts) from draft_now group by eid
    on conflict (list_id, entity_id) do update set excluded = false where m.excluded and not m.pinned and not excluded.hosts;');
select pg_temp.put_in('public.draft_change(public.list_drafts,integer)', '    if t.change = ''gone'' then', '    if t.change = ''aside'' then
      if t.answer is distinct from ''off'' then perform public.make_hosts(d.list_id, array[e.id]); end if;
      update public.list_draft_things set done = true, before = jsonb_build_object(''overrides'', e.overrides, ''fields'', ''{}''::jsonb, ''pinned'', m.pinned, ''excluded'', m.excluded) where id = t.id;
      continue;
    end if;
    if t.change = ''gone'' then');
select pg_temp.put_in('public.draft_take_back(public.list_drafts,integer)', '      if t.change = ''gone'' then', '      if t.change = ''aside'' and t.answer is distinct from ''off'' then
        perform public.make_homes(d.list_id, array[t.entity_id]);
        update public.list_members set pinned = (t.before ->> ''pinned'')::boolean, excluded = (t.before ->> ''excluded'')::boolean where list_id = d.list_id and entity_id = t.entity_id;
        perform public.refresh_entities(array[t.entity_id]);
      end if;
      if t.change = ''gone'' then');
select pg_temp.put_in('public.admin_drafts()', '''gone'', n.gone)', '''gone'', n.gone, ''aside'', n.aside)');
select pg_temp.put_in('public.admin_drafts()', 'count(*) filter (where t.change = ''gone'') as gone', 'count(*) filter (where t.change = ''gone'') as gone, count(*) filter (where t.change = ''aside'' or t.hosts and s.state = ''on'') as aside');
select pg_temp.put_in('public.admin_draft(bigint)', '''gone'', (select count(*) from s where change = ''gone''))', '''gone'', (select count(*) from s where change = ''gone''), ''aside'', (select count(*) from s where change = ''aside'')),
    ''hosts'', (select count(*) from s where hosts and state = ''on'')');
select pg_temp.put_in('public.admin_draft_things(bigint,text,text,integer,integer)', 'in (''new'', ''changed'', ''gone'') then t.change = p_show', 'in (''new'', ''changed'', ''gone'', ''aside'') then t.change = p_show when p_show = ''hosts'' then t.hosts');
select pg_temp.put_in('public.admin_draft(bigint)', 'where grp is null and change = ''new'' and state <> ''out'' and not done)', 'where grp is null and not hosts and change = ''new'' and state <> ''out'' and not done)');
select pg_temp.put_in('public.admin_draft_things(bigint,text,text,integer,integer)', 'when p_show = ''rest'' then t.grp is null and not t.done', 'when p_show = ''rest'' then t.grp is null and not t.hosts and not t.done');
-- The page knows whether to look further than the list itself.
select pg_temp.put_in('public.list_basics(bigint)', 'and m.rank is not null))', 'and m.rank is not null), ''hosts'', (select l.takes_hosts from public.lists l where l.id = p_list))');
select pg_temp.put_in('public.health_area(text)', '''my_add_missing''', '''my_add_missing'', ''my_hosts_to_add''');

revoke all on function public.host_left(), public.saw_at(uuid, bigint[]), public.settle_hosts(uuid, bigint[]), public.settle_saw(uuid, bigint[]),
  public.make_homes(bigint, bigint[]), public.make_hosts(bigint, bigint[]), public.my_hosts_to_add(bigint, text, int) from public, anon, authenticated;
grant execute on function public.my_hosts_to_add(bigint, text, int) to authenticated;
