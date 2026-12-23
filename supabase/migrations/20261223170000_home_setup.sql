set lock_timeout = '8s';
-- Setting up Home (Alex, 23 Dec 2026): a list you follow can stay away from Home, you choose the order, and with lists in
-- several themes Home shows them per theme.
alter table public.list_follows add column on_home boolean not null default true;
comment on column public.list_follows.on_home is 'Off: still followed and counted, but not on Home. Goes with the row, so following again shows the list again.';

-- Your themes follow from your lists. Only what you changed yourself is kept here, as in list_part_choices.
create table public.user_themes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme_id int not null references public.themes(id) on delete cascade,
  shown boolean not null,
  chosen_at timestamptz not null default now(),
  primary key (user_id, theme_id)
);
comment on table public.user_themes is 'Themes a person added to Home (shown) or took off it. No row: it follows from the lists they follow.';
create index user_themes_theme_idx on public.user_themes (theme_id);
alter table public.user_themes enable row level security;
create policy "own themes" on public.user_themes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.user_themes from anon, authenticated;
grant select, insert, update, delete on public.user_themes to authenticated;

-- What Home needs to sort your lists by theme: every theme with your choice, and per list its themes and category.
create function public.my_home_themes() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'themes', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'key', t.key, 'name', t.name, 'shown', c.shown) order by t.position, t.id)
      from public.themes t
      left join public.user_themes c on c.theme_id = t.id and c.user_id = (select auth.uid())), '[]'),
    'lists', coalesce((
      select jsonb_object_agg(f.list_id, coalesce(b.ids, '[]'))
      from public.list_follows f
      left join lateral (select jsonb_agg(v.theme_id) as ids from public.list_browse_themes v where v.list_id = f.list_id) b on true
      where f.user_id = (select auth.uid())), '{}'))
$$;
revoke all on function public.my_home_themes() from public, anon;
grant execute on function public.my_home_themes() to authenticated;

-- Puts your lists in this order. Lists that are not named keep their order, after these.
create function public.my_home_order(p_list_ids bigint[]) returns void
language sql set search_path = '' as $$
  update public.list_follows f set position = n.nr
  from (
    select o.list_id, (row_number() over (order by array_position(p_list_ids, o.list_id) nulls last, o.position, o.followed_at))::int - 1 as nr
    from public.list_follows o where o.user_id = (select auth.uid())
  ) n
  where f.user_id = (select auth.uid()) and f.list_id = n.list_id and f.position <> n.nr
$$;
revoke all on function public.my_home_order(bigint[]) from public, anon;
grant execute on function public.my_home_order(bigint[]) to authenticated;
