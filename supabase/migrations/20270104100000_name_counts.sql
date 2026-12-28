-- How many names of a kind can be searched besides the things on a catalogue (known_titles, known_artists), so that a page
-- can say "Search 202,000 films" without counting hundreds of thousands of rows. The imports of those names keep it.
create table public.name_counts (kind text primary key, names int not null check (names >= 0));
alter table public.name_counts enable row level security;
create policy "Everybody reads it" on public.name_counts for select using (true);
revoke all on public.name_counts from anon, authenticated;
grant select on public.name_counts to anon, authenticated;

create function public.count_names() returns void language sql security definer set search_path = '' as $$
  with now as (
    select public.title_kind(kind) as kind, count(*)::int as names from public.known_titles group by kind
    union all select 'artist', count(*)::int from public.known_artists)
  insert into public.name_counts as c select kind, names from now where names > 0
  on conflict (kind) do update set names = excluded.names where c.names <> excluded.names
$$;
revoke all on function public.count_names() from public, anon, authenticated;
grant execute on function public.count_names() to service_role;
select public.count_names();
