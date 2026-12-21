create or replace function public.slugify(p text) returns text
language sql immutable set search_path = '' as $$
  select trim(both '-' from regexp_replace(lower(extensions.unaccent(coalesce(p, ''))), '[^a-z0-9]+', '-', 'g'));
$$;

create or replace function public.make_username(p_name text) returns text
language plpgsql set search_path = '' as $$
declare base text; cand text; n int := 1;
begin
  base := left(regexp_replace(lower(extensions.unaccent(coalesce(p_name, ''))), '[^a-z0-9]+', '', 'g'), 24);
  if length(base) < 3 then base := 'traveller'; end if;
  cand := base;
  while exists (select 1 from public.profiles where lower(username) = cand)
        or cand in ('admin','login','register','settings','api','backfill','browse','feed','lists','entities','me','u','explore','auth') loop
    n := n + 1;
    cand := base || n::text;
  end loop;
  return cand;
end $$;

-- New sign-ups get a profile with a username.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  v_name := coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1), 'traveller');
  insert into public.profiles (id, username, display_name, avatar_url)
  values (new.id, public.make_username(v_name), v_name,
          coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Closure per kind; every entity also gets a depth-0 self row (kind geographic)
-- so direct list membership and roll-ups share one join.
create or replace function public.rebuild_containment_closure() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.containment_closure;
  insert into public.containment_closure (ancestor_id, descendant_id, kind, depth)
  with recursive walk(anc, des, kind, depth) as (
    select parent_id, child_id, kind, 1 from public.containment_edges
    union all
    select e.parent_id, w.des, w.kind, w.depth + 1
    from walk w join public.containment_edges e on e.child_id = w.anc and e.kind = w.kind
    where w.depth < 20
  )
  select anc, des, kind, min(depth) from walk group by anc, des, kind
  union all
  select id, id, 'geographic'::public.containment_kind, 0 from public.entities;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.entity_ancestors(p_id bigint, p_kind public.containment_kind default 'geographic')
returns setof bigint language sql stable set search_path = '' as $$
  select ancestor_id from public.containment_closure
  where descendant_id = p_id and kind = p_kind and depth > 0;
$$;

create or replace function public.resolve_entity(p_id bigint) returns bigint
language sql stable set search_path = '' as $$
  select coalesce((select surviving_id from public.entity_merges
                   where merged_id = p_id and unmerged_at is null), p_id);
$$;

create or replace function public.refresh_list_member_places() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.list_member_places;
  insert into public.list_member_places (list_id, entity_id, place_id)
  with m as (select list_id, entity_id from public.list_members where excluded = false)
  select m.list_id, m.entity_id, cc.ancestor_id
  from m join public.containment_closure cc
    on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.depth > 0
  union
  select m.list_id, m.entity_id, cg.ancestor_id
  from m
  join public.containment_closure ck on ck.ancestor_id = m.entity_id and ck.kind = 'component' and ck.depth > 0
  join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = 'geographic' and cg.depth > 0;
  get diagnostics n = row_count;
  return n;
end $$;

-- Progress: roll-ups are COUNT(DISTINCT), logs resolve through live merges.
create or replace function public.recompute_user_progress(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.user_list_progress where user_id = p_user_id;
  with user_logs as (
    select coalesce(m.surviving_id, l.entity_id) as entity_id, l.mode
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = p_user_id and l.status = 'logged'
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id, ul.mode
    from user_logs ul join public.containment_closure cc on cc.descendant_id = ul.entity_id
  ),
  totals as (
    select list_id, count(*)::int as total from public.list_members where excluded = false group by list_id
  )
  insert into public.user_list_progress (user_id, list_id, mode, logged_count, total_count, updated_at)
  select p_user_id, lm.list_id, r.mode, count(distinct lm.entity_id)::int, t.total, now()
  from public.list_members lm
  join reached r on r.entity_id = lm.entity_id
  join totals t on t.list_id = lm.list_id
  where lm.excluded = false
  group by lm.list_id, r.mode, t.total;
end $$;

create or replace function public.recompute_my_progress() returns void
language sql security definer set search_path = '' as $$
  select public.recompute_user_progress(auth.uid()) where auth.uid() is not null;
$$;

-- Best frame per list, global or scoped to a place the person reached.
create or replace function public.profile_stat_frames(p_user_id uuid, p_limit int default 6)
returns table(list_id bigint, list_name text, list_slug text, place_id bigint, place_name text,
              logged_count int, total_count int, rate real, score real)
language sql stable security definer set search_path = '' as $$
  with allowed as (
    select 1 from public.profiles p
    where p.id = p_user_id and (p.profile_public or p.id = auth.uid())
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    join public.containment_closure cc on cc.descendant_id = coalesce(m.surviving_id, l.entity_id)
    where l.user_id = p_user_id and l.status = 'logged' and exists (select 1 from allowed)
  ),
  global as (
    select p.list_id, max(p.logged_count)::int as logged, max(p.total_count)::int as total
    from public.user_list_progress p
    where p.user_id = p_user_id and exists (select 1 from allowed)
    group by p.list_id
  ),
  scoped as (
    select lmp.list_id, lmp.place_id,
           count(distinct lmp.entity_id) filter (where r.entity_id is not null)::int as logged,
           count(distinct lmp.entity_id)::int as total
    from public.list_member_places lmp
    join global g on g.list_id = lmp.list_id and g.logged > 0 and g.total >= 20
    left join reached r on r.entity_id = lmp.entity_id
    where lmp.place_id in (select entity_id from reached)
    group by lmp.list_id, lmp.place_id
  ),
  frames as (
    select g.list_id, null::bigint as place_id, g.logged, g.total, 1.0::real as w
    from global g where g.total >= 5 and g.logged >= 2
    union all
    select s.list_id, s.place_id, s.logged, s.total, 0.9::real
    from scoped s join global g on g.list_id = s.list_id
    where s.total >= 5 and s.logged >= 2 and s.total < g.total
  ),
  scored as (
    select f.*, (f.logged::real / f.total)::real as rate,
           ((f.logged::real / f.total) * coalesce(c.completability, 0.5)
             * least(1.0, ln(f.logged + 1) / ln(20)) * f.w)::real as score
    from frames f
    join public.lists l on l.id = f.list_id
    left join public.catalogues c on c.id = l.catalogue_id
  ),
  best as (select distinct on (s.list_id) s.* from scored s order by s.list_id, s.score desc)
  select b.list_id, l.name, l.slug, b.place_id, pe.canonical_name, b.logged, b.total, b.rate, b.score
  from best b
  join public.lists l on l.id = b.list_id
  left join public.entities pe on pe.id = b.place_id
  order by b.score desc, l.name
  limit p_limit;
$$;

-- Must return zero rows: components never sit in the main UNESCO list.
create or replace function public.check_whs_parent_only()
returns table(entity_id bigint, canonical_name text)
language sql stable set search_path = '' as $$
  select e.id, e.canonical_name
  from public.list_members lm
  join public.lists l on l.id = lm.list_id and l.derived_from_entity_id is null
  join public.catalogues c on c.id = l.catalogue_id and c.key = 'unesco'
  join public.entities e on e.id = lm.entity_id
  where exists (select 1 from public.containment_edges ce where ce.child_id = e.id and ce.kind = 'component');
$$;

-- Function access: only the server (service role) runs maintenance functions.
revoke execute on function public.rebuild_containment_closure() from public, anon, authenticated;
revoke execute on function public.refresh_list_member_places() from public, anon, authenticated;
revoke execute on function public.recompute_user_progress(uuid) from public, anon, authenticated;
revoke execute on function public.make_username(text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.recompute_my_progress() from public, anon;
grant execute on function public.recompute_my_progress() to authenticated;

-- Row level security ----------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['topics','entity_types','catalogues','entities','entity_aliases','containment_edges',
    'containment_closure','list_members','list_member_places','log_field_defs','list_log_fields','entity_log_counts']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "%s are public" on public.%I for select to anon, authenticated using (true)', t, t);
  end loop;
end $$;

alter table public.entity_merges enable row level security;
alter table public.user_stat_cache enable row level security;

alter table public.lists enable row level security;
create policy "lists readable" on public.lists for select to anon, authenticated
  using (visibility <> 'private' or owner_id = (select auth.uid()));

alter table public.profiles enable row level security;
create policy "public profiles readable" on public.profiles for select to anon, authenticated
  using (profile_public or id = (select auth.uid()));
create policy "own profile editable" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()) and role = 'user' or id = (select auth.uid()) and role = (select p.role from public.profiles p where p.id = (select auth.uid())));

alter table public.logs enable row level security;
create policy "public or own logs readable" on public.logs for select to anon, authenticated
  using (user_id = (select auth.uid())
         or (visibility = 'public' and exists (select 1 from public.profiles p where p.id = logs.user_id and p.profile_public)));
create policy "own logs insert" on public.logs for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own logs update" on public.logs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own logs delete" on public.logs for delete to authenticated using (user_id = (select auth.uid()));

alter table public.log_companions enable row level security;
create policy "companions follow their log" on public.log_companions for all to authenticated
  using (exists (select 1 from public.logs l where l.id = log_id and l.user_id = (select auth.uid())))
  with check (exists (select 1 from public.logs l where l.id = log_id and l.user_id = (select auth.uid())));

alter table public.user_list_progress enable row level security;
create policy "progress readable for public profiles" on public.user_list_progress for select to anon, authenticated
  using (user_id = (select auth.uid())
         or exists (select 1 from public.profiles p where p.id = user_list_progress.user_id and p.profile_public));
