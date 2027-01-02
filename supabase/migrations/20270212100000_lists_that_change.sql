-- Lists that change every year (Alex, 2 Jan 2027). What leaves one is remembered with its years. On a list with a total it no longer
-- counts and stands at the bottom for who logged it ("shows"); a star that was lost stays and counts for who went there while it had
-- one ("counts"). Lists that only grow have no rule and stay as they were.
set lock_timeout = '8s';
create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.lists
  add column left_rule text check (left_rule in ('shows', 'counts')),
  add column left_as text check (length(left_as) <= 40),
  add column edition int,
  add column renews int[] check (renews <@ array[1,2,3,4,5,6,7,8,9,10,11,12]);
comment on column public.lists.left_rule is 'What happens with what leaves it: shows = at the bottom for who logged it, counts = keeps counting for who had it. Empty: it only grows.';
comment on column public.lists.left_as is 'What something says that left a list with "counts": "Had a star".';
comment on column public.lists.edition is 'The year of the version that is live, when it has one: 2027.';
comment on column public.lists.renews is 'The months in which to look for a new version.';
-- Not valid_from, which says when we put it here.
alter table public.list_members add column new_in int;
comment on column public.list_members.new_in is 'Came on a list that changes with the version of this year.';
alter table public.list_drafts add column was jsonb;
comment on column public.list_drafts.was is 'The edition and the order of the list before this update, for undo.';

create table public.list_past (
  list_id bigint not null references public.lists (id) on delete cascade,
  entity_id bigint not null references public.entities (id) on delete cascade,
  since int,
  until int not null,
  primary key (list_id, entity_id, until)
);
create index list_past_entity_idx on public.list_past (entity_id);
alter table public.list_past enable row level security;
create policy "past follows its list" on public.list_past for select to anon, authenticated using (list_id in (select l.id from public.lists l));
revoke all on public.list_past from public, anon, authenticated;
grant select on public.list_past to anon, authenticated;
comment on table public.list_past is 'What was on a list before, with the years. since empty: not known. Written by leave_list() only.';

-- Somebody took a log off and has it back within a month (Undo, "Bring back"): then it stands on the list again.
create table public.list_had (
  user_id uuid not null references auth.users (id) on delete cascade,
  list_id bigint not null references public.lists (id) on delete cascade,
  entity_id bigint not null references public.entities (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (user_id, list_id, entity_id)
);
create index list_had_list_idx on public.list_had (list_id);
create index list_had_entity_idx on public.list_had (entity_id);
alter table public.list_had enable row level security;
revoke all on public.list_had from public, anon, authenticated;

-- ── Leaving and coming back ─────────────────────────────────────────────────────────────────
-- Without a year: what goes in the first months of a year was last on it the year before.
create function public.leave_list(p_list bigint, p_things bigint[], p_until int default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_until int := coalesce(p_until, extract(year from now() - interval '3 months')::int); v_rule text;
begin
  select l.left_rule into v_rule from public.lists l where l.id = p_list;
  insert into public.list_past (list_id, entity_id, since, until)
    select m.list_id, m.entity_id, case when m.new_in <= v_until then m.new_in end, v_until from public.list_members m where m.list_id = p_list and m.entity_id = any (p_things) on conflict do nothing;
  update public.list_members set new_in = null where list_id = p_list and entity_id = any (p_things) and new_in is not null;
  if v_rule = 'counts' then perform public.make_hosts(p_list, p_things);
  else
    -- "hosts" means the same as on a list of venues: not on it, and offered again when a later version has it.
    update public.list_members set hosts = true, pinned = false, excluded = true where list_id = p_list and entity_id = any (p_things);
    perform public.refresh_members(p_things);
  end if;
  return v_until;
end $$;

-- These things stay on the list for this person only.
create function public.keep_had(p_user uuid, p_lists bigint[], p_things bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.list_waiting (list_id, entity_id, user_id, how, key) select x.l, x.e, p_user, 'kept', gen_random_uuid() from unnest(p_lists, p_things) x(l, e) on conflict do nothing;
  update public.list_members m set excluded = false from unnest(p_lists, p_things) x(l, e) where m.list_id = x.l and m.entity_id = x.e and m.hosts and m.excluded;
  if found then perform public.refresh_members(p_things); end if;
end $$;

-- A visit with a date from when it had its star, or a log that comes back.
create function public.log_when_it_had() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint := public.resolve_entity(new.entity_id); v_ids bigint[]; v_year int := case when new.occurred_precision <> 'unknown' then extract(year from new.occurred_on)::int end; v_lists bigint[];
begin
  v_ids := array[v_id, new.entity_id] || array(select m.merged_id from public.entity_merges m where m.surviving_id = v_id and m.unmerged_at is null);
  if not exists (select 1 from public.list_past p where p.entity_id = any (v_ids)) then return null; end if;
  select array_agg(distinct p.list_id) into v_lists from public.list_past p join public.lists l on l.id = p.list_id and l.left_rule = 'counts'
    join public.list_members m on m.list_id = p.list_id and m.entity_id = v_id and m.hosts
    where p.entity_id = any (v_ids) and (v_year <= p.until and v_year >= coalesce(p.since, 0)
      or exists (select 1 from public.list_had h where h.user_id = new.user_id and h.list_id = p.list_id and h.entity_id = v_id and h.at > now() - interval '30 days'))
      and not exists (select 1 from public.list_waiting w where w.list_id = p.list_id and w.entity_id = v_id and w.user_id = new.user_id);
  if v_lists is not null then perform public.keep_had(new.user_id, v_lists, array_fill(v_id, array[cardinality(v_lists)])); end if;
  delete from public.list_had h where h.user_id = new.user_id and h.entity_id = v_id;
  return null;
end $$;
create trigger logs_when_it_had after insert or update of occurred_on, occurred_precision, status, entity_id on public.logs
  for each row when (new.status = 'logged') execute function public.log_when_it_had();

select pg_temp.put_in('public.host_left()', 'begin
  if exists', 'begin
  if old.how = ''kept'' then
    delete from public.list_had h where h.user_id = old.user_id and h.at < now() - interval ''30 days'';
    insert into public.list_had (user_id, list_id, entity_id) select old.user_id, l.id, e.id from public.lists l, public.entities e
      where l.id = old.list_id and l.left_rule = ''counts'' and e.id = old.entity_id and exists (select 1 from auth.users u where u.id = old.user_id)
      on conflict (user_id, list_id, entity_id) do update set at = now();
  end if;
  if exists');

-- "Add a restaurant" finds what had a star: who went there then adds it. It makes the log when there is none.
create function public.my_had(p_list bigint, p_entity bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_id bigint := public.resolve_entity(p_entity);
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from public.lists l join public.list_members m on m.list_id = l.id and m.entity_id = v_id and m.hosts join public.entities e on e.id = v_id and e.status = 'active'
      where l.id = p_list and l.left_rule = 'counts' and l.visibility = 'public' and exists (select 1 from public.list_past p where p.list_id = l.id and public.resolve_entity(p.entity_id) = v_id)) then return false; end if;
  perform public.my_tick(v_id, true);
  -- Unticked on this list before: this is the answer now.
  delete from public.list_tick_exceptions where user_id = me and list_id = p_list and entity_id = v_id;
  perform public.keep_had(me, array[p_list], array[v_id]);
  return true;
end $$;

-- One row of a list, as my_list_page() gives it, for what stands on it in no other way.
create function public.past_row(p_id bigint, p_until int, p_done boolean, p_logged boolean, p_rating real, p_year int) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', e.id::text, 'name', e.canonical_name, 'slug', e.slug, 'type', t.key, 'rank', null, 'done', p_done, 'logged', p_logged, 'wished', false, 'rating', p_rating, 'logged_year', p_year,
    'year', e.year_num, 'closed', e.attributes ->> 'closed', 'reopens', e.attributes ->> 'reopens', 'until', p_until, 'country', tc -> 0 ->> 'code',
    'place', coalesce((select c.canonical_name from public.containment_closure g join public.entities c on c.id = g.ancestor_id join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
      where g.descendant_id = e.id and g.kind = 'geographic' and g.depth > 0 order by g.depth, c.id limit 1), nullif(e.attributes ->> 'city', ''), tc -> 0 ->> 'name'))
  from public.entities e join public.entity_types t on t.id = e.entity_type_id cross join lateral (select public.thing_countries(e.id) as tc) y where e.id = p_id
$$;
create function public.my_list_past(p_list bigint, p_q text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with was as materialized (
    select public.resolve_entity(p.entity_id) as id, max(p.until) as until from public.list_past p join public.lists l on l.id = p.list_id and l.left_rule = 'counts' and l.visibility = 'public' where p.list_id = p_list group by 1),
  found as materialized (select c.id from public.search_candidates(p_q) c(id)),
  one as (select e.id, w.until, e.canonical_name from was w join found f on f.id = w.id join public.entities e on e.id = w.id and e.status = 'active'
    join public.list_members m on m.list_id = p_list and m.entity_id = e.id and m.hosts
    where not exists (select 1 from public.list_waiting x where x.list_id = p_list and x.entity_id = e.id and x.user_id = (select auth.uid()))
    order by length(e.canonical_name), e.id limit 8)
  select coalesce(jsonb_agg(public.past_row(o.id, o.until, false, false, null, null) || jsonb_build_object('had', (select l.left_as from public.lists l where l.id = p_list)) order by length(o.canonical_name), o.id), '[]') from one o
$$;

-- "No longer on it": what you logged and what left since. Never counted, and nobody else sees it.
create function public.my_list_left(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with was as materialized (
    select public.resolve_entity(p.entity_id) as id, max(p.until) as until from public.list_past p
    join public.lists l on l.id = p.list_id and l.left_rule = 'shows' and l.visibility = 'public' where p.list_id = p_list group by 1),
  one as (select w.id, w.until from was w join public.my_reached_for(p_list) r on r.entity_id = w.id
    join public.list_members m on m.list_id = p_list and m.entity_id = w.id and (m.excluded or (m.list_id, m.entity_id) in (select x.list_id, x.entity_id from public.waiting_for_others() x))
    join public.entities e on e.id = w.id and e.status = 'active'
    where (select auth.uid()) is not null
      and not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list and x.entity_id = w.id and not x.by_rule)
      -- A concert at a ground says nothing about its sport.
      and not exists (select 1 from public.venue_lists() v cross join lateral (
          select bool_and(a.saw is not null and v.category <> all (a.saw)) as other from public.saw_at((select auth.uid()), array[w.id]) a) s where v.list_id = p_list and s.other))
  select coalesce(jsonb_agg(public.past_row(o.id, o.until, true, coalesce(g.logged, false), g.rating, g.logged_year) order by o.until desc, g.last_on desc nulls last, o.id), '[]')
  from one o left join public.my_logs_for(p_list) g on g.entity_id = o.id
$$;
-- On the page of a thing: a star it had, and whether it counts for you because you were there in time. The shortest list first.
create function public.thing_past(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('list', x.list_id::text, 'had', x.left_as, 'until', x.until, 'yours', x.yours) order by x.total, x.list_id), '[]') from (
    select l.id as list_id, l.left_as, max(p.until) as until, coalesce((select z.members from public.list_sizes z where z.list_id = l.id), 0) as total,
      exists (select 1 from public.list_waiting w where w.list_id = l.id and w.entity_id = i.id and w.user_id = (select auth.uid()) and w.how = 'kept') as yours
    from (select public.resolve_entity(p_id) as id) i
    join public.list_past p on p.entity_id = i.id or p.entity_id in (select g.merged_id from public.entity_merges g where g.surviving_id = i.id and g.unmerged_at is null)
    join public.lists l on l.id = p.list_id and l.left_rule = 'counts' and l.left_as is not null and l.visibility = 'public'
    join public.list_members m on m.list_id = l.id and m.entity_id = i.id and m.hosts group by l.id, l.left_as, i.id) x
$$;
-- "New in 2027": what the version that is live brought. The same for everybody.
create function public.list_new_ones(p_list bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(m.entity_id::text), '[]') from public.lists l join public.list_members m on m.list_id = l.id and not m.excluded
  where l.id = p_list and l.left_rule = 'shows' and m.new_in = l.edition
$$;
revoke all on function public.leave_list(bigint, bigint[], int), public.keep_had(uuid, bigint[], bigint[]), public.log_when_it_had(), public.my_had(bigint, bigint), public.past_row(bigint, int, boolean, boolean, real, int),
  public.my_list_past(bigint, text), public.my_list_left(bigint), public.list_new_ones(bigint), public.thing_past(bigint) from public, anon, authenticated;
grant execute on function public.my_had(bigint, bigint), public.my_list_past(bigint, text), public.my_list_left(bigint), public.past_row(bigint, int, boolean, boolean, real, int) to authenticated;
grant execute on function public.list_new_ones(bigint), public.thing_past(bigint) to anon, authenticated;

-- ── An update of a list ─────────────────────────────────────────────────────────────────────
select pg_temp.put_in('public.draft_change(public.list_drafts,integer)',
  'update public.list_members set pinned = t.answer <> ''off'', excluded = t.answer = ''off'' where list_id = d.list_id and entity_id = e.id;
      if t.answer = ''off'' then perform public.refresh_members(array[e.id]); end if;
      update public.list_draft_things set done = true, before = jsonb_build_object(',
  'v := null;
      if t.answer = ''off'' and exists (select 1 from public.lists l where l.id = d.list_id and l.left_rule is not null) then
        v := jsonb_build_object(''left'', public.leave_list(d.list_id, array[e.id], (d.about ->> ''edition'')::int - 1), ''since'', m.new_in);
      else
        update public.list_members set pinned = t.answer <> ''off'', excluded = t.answer = ''off'' where list_id = d.list_id and entity_id = e.id;
        if t.answer = ''off'' then perform public.refresh_members(array[e.id]); end if;
      end if;
      update public.list_draft_things set done = true, before = coalesce(v, ''{}'') || jsonb_build_object(');
select pg_temp.put_in('public.draft_take_back(public.list_drafts,integer)', 'if t.change = ''gone'' then
', 'if t.change = ''gone'' then
        if t.before ? ''left'' then
          perform public.make_homes(d.list_id, array[t.entity_id]);
          delete from public.list_past where list_id = d.list_id and entity_id = t.entity_id and until = (t.before ->> ''left'')::int;
          update public.list_members set new_in = (t.before ->> ''since'')::int where list_id = d.list_id and entity_id = t.entity_id;
        end if;
');
-- What came back in this update was off the list before it, whether somebody logged it or not.
select pg_temp.put_in('public.draft_take_back(public.list_drafts,integer)', 'and not exists (select 1 from public.logs l where l.entity_id = i.entity_id)',
  'and (not exists (select 1 from public.logs l where l.entity_id = i.entity_id) or not i.made and exists (select 1 from public.list_past p where p.list_id = d.list_id and p.entity_id = i.entity_id))');
select pg_temp.put_in('public.draft_take_back(public.list_drafts,integer)', 'delete from public.list_members where list_id = d.list_id and entity_id = any(v_all);',
  'delete from public.list_members where list_id = d.list_id and entity_id = any(v_all);
    insert into public.list_members (list_id, entity_id, hosts, excluded) select distinct p.list_id, p.entity_id, true, true from public.list_past p where p.list_id = d.list_id and p.entity_id = any (v_all);
    if found and exists (select 1 from public.lists l where l.id = d.list_id and l.left_rule = ''counts'') then
      perform public.make_hosts(d.list_id, array(select distinct p.entity_id from public.list_past p where p.list_id = d.list_id and p.entity_id = any (v_all)));
    end if;');

alter table public.notices drop constraint notices_kind_check;
alter table public.notices add constraint notices_kind_check check (kind in ('approved', 'declined', 'taken_down', 'followers', 'suggested', 'joined', 'invited', 'used', 'not_used', 'given', 'visual', 'left_off', 'moved', 'renewed')) not valid;
alter table public.notices validate constraint notices_kind_check;
create unique index notices_renewed_once on public.notices (list_id, user_id, n) where kind = 'renewed';

-- Once everything of it is there: since when things are on it, the year, the new order, and one message per follower.
create function public.draft_edition(d public.list_drafts) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_year int := (d.about ->> 'edition')::int; v_ranks jsonb := '{}';
begin
  select * into l from public.lists where id = d.list_id;
  if d.kind = 'new' then
    if v_year is not null then update public.lists set edition = v_year where id = l.id; end if;
    return;
  end if;
  if l.left_rule is not null then
    update public.list_members m set new_in = coalesce(v_year, extract(year from now())::int)
      where m.list_id = l.id and m.new_in is null and m.entity_id in (select t.entity_id from public.list_draft_things t where t.draft_id = d.id and t.done and t.change = 'new');
  end if;
  if v_year is null or d.was is not null then return; end if;
  if d.about ? 'ranks' and not l.order_locked then
    select coalesce(jsonb_object_agg(m.entity_id, m.rank), '{}') into v_ranks from public.list_members m where m.list_id = l.id and m.rank is not null;
    update public.list_members m set rank = x.rank from (
      select public.resolve_entity(e.id) as id, min(r.value::int) as rank from jsonb_each_text(d.about -> 'ranks') r join public.entities e on e.source = split_part(r.key, ' ', 1) and e.natural_key = substr(r.key, strpos(r.key, ' ') + 1) group by 1) x
      where m.list_id = l.id and m.entity_id = x.id and m.rank is distinct from x.rank;
  end if;
  update public.list_drafts set was = jsonb_build_object('edition', l.edition, 'ranks', v_ranks) where id = d.id;
  if v_year > coalesce(l.edition, 0) then
    update public.lists set edition = v_year where id = l.id;
    if l.left_rule = 'shows' and exists (select 1 from public.list_draft_things t where t.draft_id = d.id and t.done and (t.change = 'new' or t.change = 'gone' and t.answer = 'off')) then
      insert into public.notices (user_id, list_id, kind, n) select f.user_id, l.id, 'renewed', v_year from public.list_follows f where f.list_id = l.id on conflict do nothing;
    end if;
  end if;
end $$;
create function public.draft_edition_back(d public.list_drafts) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if d.was is null then return; end if;
  update public.list_members m set rank = (d.was -> 'ranks' ->> m.entity_id::text)::int where m.list_id = d.list_id and d.was -> 'ranks' <> '{}' and m.rank is distinct from (d.was -> 'ranks' ->> m.entity_id::text)::int;
  update public.lists set edition = (d.was ->> 'edition')::int where id = d.list_id;
  delete from public.notices where list_id = d.list_id and kind = 'renewed' and n = (d.about ->> 'edition')::int and n > coalesce((d.was ->> 'edition')::int, 0);
  update public.list_drafts set was = null where id = d.id;
end $$;
revoke all on function public.draft_edition(public.list_drafts), public.draft_edition_back(public.list_drafts) from public, anon, authenticated;
select pg_temp.put_in('public.admin_draft_step(bigint,integer)', 'perform public.draft_apply_check(d);', 'perform public.draft_apply_check(d);
      perform public.draft_edition(d);
      -- What an update brings to a part belongs on its bigger list too. That was forgotten until now.
      if d.kind = ''update'' and exists (select 1 from public.lists l where l.id = d.list_id and l.part_of_id is not null) then perform public.fill_bigger(d.list_id); end if;');
select pg_temp.put_in('public.admin_draft_step(bigint,integer)', 'if n = 0 then
      update public.catalogue_edits set undone_at = now() where id = d.edit_id;', 'if n = 0 then
      perform public.draft_edition_back(d);
      update public.catalogue_edits set undone_at = now() where id = d.edit_id;');
-- What only one person keeps on the part is nothing for the bigger one.
select pg_temp.put_in('public.fill_bigger(bigint)', 'm.list_id = l.id and not m.excluded', 'm.list_id = l.id and not m.excluded and not m.hosts');
select pg_temp.put_in('public.draft_apply_check(public.list_drafts)', 'picked = case when c ? ''picked_by''',
  'left_rule = coalesce(c ->> ''leaves'', left_rule), left_as = coalesce(c ->> ''left_as'', left_as), renews = case when jsonb_typeof(c -> ''renews'') = ''array'' then array(select x::int from jsonb_array_elements_text(c -> ''renews'') x) else renews end,
    picked = case when c ? ''picked_by''');

select pg_temp.put_in('public.my_news()', '''slug'', l.slug))', '''slug'', l.slug)) || case when n.kind = ''renewed'' then jsonb_build_object(
            ''been'', coalesce((select p.done from public.my_lists_progress_in_parts(array[l.id]) p), 0), ''category'', public.list_category(l.id), ''word'', l.tick_word) else ''{}'' end');

-- ── Settings in the back-end ────────────────────────────────────────────────────────────────
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', '''short_name'', ''quiet''))', '''short_name'', ''quiet'', ''left_rule'', ''left_as'', ''renews''))');
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', 'if v_changed ->> ''follow_mode'' not in', 'if v_changed ->> ''left_rule'' not in (''shows'', ''counts'') then raise exception ''Unknown choice''; end if;
  if v_changed ->> ''follow_mode'' not in');
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', 'picked = case when v_changed ? ''picked''', 'left_rule = case when v_changed ? ''left_rule'' then v_changed ->> ''left_rule'' else left_rule end,
    left_as = case when v_changed ? ''left_as'' then left(nullif(trim(v_changed ->> ''left_as''), ''''), 40) else left_as end,
    renews = case when not v_changed ? ''renews'' then renews when jsonb_typeof(v_changed -> ''renews'') = ''array'' then array(select x::int from jsonb_array_elements_text(v_changed -> ''renews'') x order by 1) end,
    picked = case when v_changed ? ''picked''');
select pg_temp.put_in('public.admin_list(bigint,text,text,integer,integer)', '''yearly'', l.yearly,', '''yearly'', l.yearly, ''left_rule'', l.left_rule, ''left_as'', l.left_as, ''renews'', to_jsonb(l.renews), ''edition'', l.edition,');
select pg_temp.put_in('public.admin_draft(bigint)', '''kind'', d.kind,', '''kind'', d.kind, ''edition'', (d.about ->> ''edition'')::int, ''leaves'', (select l.left_rule from public.lists l where l.id = d.list_id),');

-- ── Which lists change, and when ────────────────────────────────────────────────────────────
update public.lists l set left_rule = x.rule, left_as = x.says, renews = x.months from (values
  ('michelin-star-restaurants', 'counts', 'Had a star', array[2,3,5,6,10,11]), ('michelin-three-star-restaurants', 'counts', 'Had three stars', array[2,3,5,6,10,11]),
  ('current-f1-circuits', 'shows', null, array[12]), ('the-world-s-50-best-restaurants', 'shows', null, array[9]), ('world-s-50-best-vineyards', 'shows', null, array[11]),
  ('english-league-grounds', 'shows', null, array[7]), ('nba-arenas', 'shows', null, array[10]), ('nhl-arenas', 'shows', null, array[10]), ('nfl-stadiums', 'shows', null, array[9]), ('mlb-ballparks', 'shows', null, array[4]),
  ('uci-worldtour', 'shows', null, array[7]), ('uci-women-s-worldtour', 'shows', null, array[7]), ('cyclocross-world-cup', 'shows', null, array[4]), ('hg-cross', 'shows', null, array[4]), ('superprestige', 'shows', null, array[4]), ('x2o-trofee', 'shows', null, array[4]), ('spring-classics', 'shows', null, array[2]),
  ('ironman', 'shows', null, array[12]), ('challenge', 'shows', null, array[12]), ('world-trail-majors', 'shows', null, array[11]), ('tennis-tournaments', 'shows', null, array[12]),
  ('most-visited-art-museums', 'shows', null, array[4]), ('eat-out-stars', 'shows', null, array[3]), ('uk-garden-birds', 'shows', null, array[4]), ('50-biggest-us-fast-food-chains', 'shows', null, array[8])
  ) x(slug, rule, says, months) where l.slug = x.slug and l.owner_id is null;
update public.lists set left_rule = 'shows' where owner_id is null and city_id is not null and name like 'Top %';
-- These only grow or hardly change, and still want a look each year.
update public.lists set renews = array[1] where owner_id is null and slug in ('trappist-breweries', 'us-national-parks') and renews is null;

-- An update filled in "Keep" for what a source no longer had and then never asked again: 41 things on six lists. The next update asks.
update public.list_members m set pinned = false from public.list_draft_things t join public.list_drafts d on d.id = t.draft_id join public.lists l on l.id = d.list_id and l.left_rule is not null
  where t.change = 'gone' and t.answer = 'on' and t.done and m.list_id = d.list_id and m.entity_id = t.entity_id and m.pinned;

-- Formula 1 in 2027: Portimão and Istanbul are new, Zandvoort stopped and Barcelona shares its place with Spa.
update public.lists set edition = 2027 where slug = 'current-f1-circuits' and owner_id is null;
update public.list_members m set new_in = 2027 from public.lists l, public.entities e
  where l.slug = 'current-f1-circuits' and l.owner_id is null and m.list_id = l.id and e.id = m.entity_id and e.source = 'wikidata' and e.natural_key in ('Q789427', 'Q172743');
insert into public.list_past (list_id, entity_id, until) select l.id, e.id, 2026 from public.lists l, public.entities e
  where l.slug = 'current-f1-circuits' and l.owner_id is null and e.source = 'wikidata' and e.natural_key in ('Q173083', 'Q171404') and e.status <> 'merged' on conflict do nothing;
insert into public.list_members (list_id, entity_id, hosts, excluded) select p.list_id, p.entity_id, true, true from public.list_past p on conflict do nothing;
