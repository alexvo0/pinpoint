-- Following a list (the word in the app is Follow). Home shows the lists you follow, in your own order.
create table public.list_follows (
  user_id uuid not null references public.profiles(id) on delete cascade,
  list_id bigint not null references public.lists(id) on delete cascade,
  position int not null default 0,
  followed_at timestamptz not null default now(),
  primary key (user_id, list_id)
);
create index list_follows_list_idx on public.list_follows (list_id);
alter table public.list_follows enable row level security;
create policy "own follows" on public.list_follows for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "follows of public profiles" on public.list_follows for select to anon, authenticated
  using (exists (select 1 from public.profiles p where p.id = user_id and p.profile_public)
         and not public.list_progress_hidden(user_id, list_id));

-- Follower count per list, for Explore ("what is popular"). Counts everyone, names nobody.
create or replace function public.list_follower_counts(p_list_ids bigint[])
returns table (list_id bigint, followers bigint)
language sql stable security definer set search_path = '' as $$
  select f.list_id, count(*) from public.list_follows f
  where f.list_id = any(p_list_ids) group by f.list_id
$$;
revoke all on function public.list_follower_counts(bigint[]) from public;
grant execute on function public.list_follower_counts(bigint[]) to anon, authenticated;
