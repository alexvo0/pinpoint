set lock_timeout = '8s';
-- The profile page. Strangers see only counts and the lists someone pinned, until that person opens up their lists
-- (Alex, 22 Dec 2026). Until now the lists and progress of everyone with a public profile were open to all.
alter table public.profiles add column if not exists show_lists boolean not null default false;
comment on column public.profiles.show_lists is
  'Others may see the lists this person follows, their progress and their public logs. Off: only counts and pinned lists, through profile_page().';
grant update (show_lists) on public.profiles to authenticated;

drop policy "follows of public profiles" on public.list_follows;
create policy "follows of open profiles" on public.list_follows for select to anon, authenticated
  using (exists (select 1 from public.profiles p where p.id = user_id and p.profile_public and p.show_lists)
         and not public.list_progress_hidden(user_id, list_id));

drop policy "progress readable for public profiles" on public.user_list_progress;
create policy "progress readable for open profiles" on public.user_list_progress for select to anon, authenticated
  using (user_id = (select auth.uid())
         or (exists (select 1 from public.profiles p where p.id = user_list_progress.user_id and p.profile_public and p.show_lists)
             and not public.list_progress_hidden(user_list_progress.user_id, user_list_progress.list_id)));

-- Other people's settings rows are never read directly: profile_page() gives the pins.
drop policy "visible pins of public profiles" on public.user_list_settings;

drop policy "public or own logs readable" on public.logs;
create policy "public or own logs readable" on public.logs for select to anon, authenticated
  using (user_id = (select auth.uid())
         or (visibility = 'public' and exists (
           select 1 from public.profiles p where p.id = logs.user_id and p.profile_public and p.show_lists)));

-- The stat frames read past RLS, so they follow the same switch.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.profile_stat_frames(uuid,int)'::regprocedure);
  if strpos(d, '(p.profile_public or p.id = auth.uid())') = 0 then raise exception 'profile_stat_frames has changed'; end if;
  execute replace(d, '(p.profile_public or p.id = auth.uid())', '((p.profile_public and p.show_lists) or p.id = auth.uid())');
end $$;

-- Someone's profile as other people may see it, or null. Counts come from logs that are not private, inside the part
-- of each list the person chose, and without the ticks they took off. Hidden lists, private lists and drafts never show.
create or replace function public.profile_page(p_username text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with who as (
    select p.id, p.username, p.display_name, p.bio, p.show_lists
    from public.profiles p
    where lower(p.username) = lower(p_username) and p.profile_public
  ),
  mine as (
    select distinct coalesce(m.surviving_id, l.entity_id) as entity_id
    from who join public.logs l on l.user_id = who.id and l.status = 'logged' and l.visibility <> 'private'
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    -- A draft is a thing others can't see yet, so it doesn't count for them either.
    join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id) and e.status <> 'draft'
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from mine join public.containment_closure cc on cc.descendant_id = mine.entity_id
  ),
  followed as (
    select l.id, l.name, l.slug, t.key as category, f.position, f.followed_at, s.pin_position, s.part_id
    from who
    join public.list_follows f on f.user_id = who.id
    join public.lists l on l.id = f.list_id and l.visibility = 'public'
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    left join public.user_list_settings s on s.user_id = who.id and s.list_id = l.id
    where not coalesce(s.progress_hidden, false)
  ),
  shown as (
    select f.* from followed f, who where who.show_lists or f.pin_position is not null
    order by f.pin_position nulls last, f.position, f.followed_at limit 200
  ),
  counts as (
    select sh.id,
           count(*) filter (where r.entity_id is not null and x.entity_id is null)::int as done,
           count(lm.entity_id)::int as total
    from who, shown sh
    join public.list_members lm on lm.list_id = sh.id and not lm.excluded
    left join reached r on r.entity_id = lm.entity_id
    left join public.list_tick_exceptions x
      on x.user_id = (select id from who) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
    where sh.part_id is null or exists (
      select 1 from public.list_member_places pc
      where pc.list_id = lm.list_id and pc.place_id = sh.part_id and pc.entity_id = lm.entity_id)
    group by sh.id
  )
  select jsonb_build_object(
    'username', who.username, 'name', who.display_name, 'bio', who.bio, 'open', who.show_lists,
    'things', (select count(*) from mine), 'lists', (select count(*) from followed),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id::text, 'name', sh.name, 'slug', sh.slug, 'category', sh.category, 'pin', sh.pin_position,
        'part', pe.canonical_name, 'done', coalesce(c.done, 0), 'total', coalesce(c.total, 0),
        'yours', exists (select 1 from public.list_follows y where y.user_id = (select auth.uid()) and y.list_id = sh.id)
      ) order by sh.position, sh.followed_at, sh.id)
      from shown sh left join counts c on c.id = sh.id left join public.entities pe on pe.id = sh.part_id), '[]'::jsonb))
  from who
$$;
revoke execute on function public.profile_page(text) from public;
grant execute on function public.profile_page(text) to anon, authenticated;

-- Your own logs, one page at a time: the diary (logged) and For later (wishlisted). Security invoker, so RLS applies.
-- categories counts everything you have; matched and years follow the search and the chosen category.
create or replace function public.my_logs_page(
  p_status text default 'logged', p_category text default null, p_q text default null,
  p_limit int default 100, p_offset int default 0)
returns jsonb
language sql stable set search_path = '' as $$
  with qs as (select nullif(public.f_unaccent(trim(coalesce(p_q, ''))), '') as q),
  own as (
    select l.id, coalesce(m.surviving_id, l.entity_id) as entity_id, l.status, l.rating, l.created_at,
           l.visibility = 'private' as private, l.occurred_precision as prec,
           case when l.occurred_precision <> 'unknown' then l.occurred_on end as day
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = (select auth.uid())
  ),
  base as (
    select o.*, e.canonical_name as name, e.slug, e.name_key, t.key as type_key, coalesce(up.key, t.key) as category,
           nullif(e.attributes->>'address', '') as street, nullif(e.attributes->>'city', '') as city_attr
    from own o
    join public.entities e on e.id = o.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join public.entity_types up on up.id = t.shown_under_id
    where o.status::text = p_status
      -- Something you did is no longer for later, also when only a tick was added.
      and (p_status = 'logged' or not exists (select 1 from own d where d.entity_id = o.entity_id and d.status = 'logged'))
  ),
  hit as (
    select b.* from base b, qs
    where (p_category is null or b.category = p_category)
      and (qs.q is null or strpos(b.name_key, qs.q) > 0
           or strpos(public.f_unaccent(coalesce(b.street, '') || ' ' || coalesce(b.city_attr, '')), qs.q) > 0)
  ),
  page as (
    select * from hit order by day desc nulls last, created_at desc, id desc
    limit least(greatest(p_limit, 0), 1000) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'things', (select count(distinct entity_id) from base),
    'matched', (select count(*) from hit),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('key', category, 'n', n) order by n desc, category)
      from (select category, count(distinct entity_id) as n from base group by category) c), '[]'::jsonb),
    'years', coalesce((select jsonb_agg(jsonb_build_object('year', y, 'n', n) order by y desc nulls last)
      from (select extract(year from day)::int as y, count(*) as n from hit group by 1) g), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id::text, 'entity', entity_id::text, 'name', name, 'slug', slug, 'type', type_key, 'street', street,
        'day', day, 'prec', prec, 'rating', rating, 'private', private,
        'place', coalesce(
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
           where cc.descendant_id = page.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1),
          city_attr,
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
           where cc.descendant_id = page.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1))
      ) order by day desc nulls last, created_at desc, id desc) from page), '[]'::jsonb))
$$;
revoke execute on function public.my_logs_page(text, text, text, int, int) from public;
grant execute on function public.my_logs_page(text, text, text, int, int) to authenticated;

-- Replaces your pins in one go, in the order given. Up to eight, only lists you follow and do not hide.
create or replace function public.set_my_pins(p_list_ids bigint[])
returns void
language plpgsql set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first'; end if;
  if coalesce(cardinality(p_list_ids), 0) > 8 then raise exception 'Eight pins is the most'; end if;
  update public.user_list_settings set pin_position = null, updated_at = now()
    where user_id = me and pin_position is not null;
  insert into public.user_list_settings as s (user_id, list_id, pin_position)
  select me, x.id, row_number() over (order by x.at)
  from (select u.id, min(u.at) as at from unnest(p_list_ids) with ordinality u(id, at) group by u.id) x
  join public.list_follows f on f.user_id = me and f.list_id = x.id
  where not public.list_progress_hidden(me, x.id)
  on conflict (user_id, list_id) do update set pin_position = excluded.pin_position, updated_at = now();
end $$;
revoke execute on function public.set_my_pins(bigint[]) from public, anon;
grant execute on function public.set_my_pins(bigint[]) to authenticated;
