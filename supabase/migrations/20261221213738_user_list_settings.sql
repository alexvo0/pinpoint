-- Per-person settings on a list: hide my progress (decided 21 Dec 2026) and
-- pin up to four lists to the profile. Hidden progress stays visible to its owner.
create table public.user_list_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  list_id bigint not null references public.lists(id) on delete cascade,
  progress_hidden boolean not null default false,
  pin_position smallint check (pin_position between 1 and 4),
  updated_at timestamptz not null default now(),
  primary key (user_id, list_id)
);
create unique index user_list_settings_pin_key on public.user_list_settings (user_id, pin_position)
  where pin_position is not null;
create index user_list_settings_list_idx on public.user_list_settings (list_id);

alter table public.user_list_settings enable row level security;
create policy "own list settings" on public.user_list_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "visible pins of public profiles" on public.user_list_settings for select to anon, authenticated
  using (not progress_hidden and exists (
    select 1 from public.profiles p where p.id = user_list_settings.user_id and p.profile_public));

-- RLS hides hidden settings rows from other people, so policies ask this
-- function (which reads past RLS) instead of querying the table directly.
create or replace function public.list_progress_hidden(p_user_id uuid, p_list_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.progress_hidden from public.user_list_settings s
                   where s.user_id = p_user_id and s.list_id = p_list_id), false);
$$;
revoke execute on function public.list_progress_hidden(uuid, bigint) from public;
grant execute on function public.list_progress_hidden(uuid, bigint) to anon, authenticated;

-- Progress on a hidden list is readable by its owner only.
drop policy "progress readable for public profiles" on public.user_list_progress;
create policy "progress readable for public profiles" on public.user_list_progress for select to anon, authenticated
  using (user_id = (select auth.uid())
         or (exists (select 1 from public.profiles p where p.id = user_list_progress.user_id and p.profile_public)
             and not public.list_progress_hidden(user_list_progress.user_id, user_list_progress.list_id)));

-- Stat frames skip hidden lists for everyone but the owner.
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
      and (p_user_id = auth.uid() or not exists (
        select 1 from public.user_list_settings s
        where s.user_id = p.user_id and s.list_id = p.list_id and s.progress_hidden))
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
