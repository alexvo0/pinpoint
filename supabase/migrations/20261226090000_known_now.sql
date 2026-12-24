-- Somebody typed the name of an artist (or a film, a book) because we didn't have it. Once we do, their own list asks:
-- is this the same one? Only they see the question, because what they typed is theirs and often private, and nothing is
-- joined without their yes. Places are left out: those are paired by where they are (note_doubles()).

-- What somebody said is another one, so it isn't asked again.
create table public.kept_apart (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_id bigint not null references public.entities(id) on delete cascade,
  type_id integer not null references public.entity_types(id) on delete cascade,
  name text not null,
  primary key (user_id, entity_id, name)
);
create index kept_apart_entity_idx on public.kept_apart (entity_id);
create index kept_apart_type_idx on public.kept_apart (type_id);
alter table public.kept_apart enable row level security;
revoke all on public.kept_apart from anon, authenticated;
comment on table public.kept_apart is 'The thing we have (entity_id) is not what this person typed as name.';

-- The things on a list of yours that you typed yourself, and the one of ours with exactly that name (accents and capitals
-- aside). When two of ours have the name nothing is said: we can't tell which. Names typed under "Who you saw" too (mine is empty).
create function public.known_on_list(p_user uuid, p_list bigint) returns table (mine bigint, ours bigint, name text)
language sql stable security definer set search_path = '' as $$
  with on_it as materialized (
    select e.id, e.entity_type_id, e.canonical_name, e.status, e.created_by, t.primitive, t.key
    from public.list_members m join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id
    where m.list_id = p_list and not m.excluded
  ), typed as (
    select o.id as mine, o.entity_type_id as type_id, o.canonical_name as name, public.f_unaccent(o.canonical_name) as s from on_it o
    where o.created_by = p_user and o.status in ('draft', 'unchecked') and o.primitive <> 'place' and o.key <> 'other'
    union
    select null, (select id from public.entity_types where key = 'artist'), min(trim(a.value ->> 'name')), public.f_unaccent(trim(a.value ->> 'name'))
    from on_it o join public.logs l on l.entity_id = o.id and l.user_id = p_user
    cross join lateral jsonb_array_elements(case when jsonb_typeof(l.fields -> 'acts') = 'array' then l.fields -> 'acts' else '[]' end) a
    where a.value ->> 'id' is null and trim(a.value ->> 'name') <> '' group by 4
  )
  select t.mine, x.ids[1], t.name
  from typed t cross join lateral (
    select array_agg(distinct e.id) as ids from (
      select i.id from public.entities i where public.f_unaccent(i.canonical_name) = t.s
      union select a.entity_id from public.entity_aliases a where public.f_unaccent(a.alias) = t.s) c
    join public.entities e on e.id = c.id and e.status = 'active' and e.entity_type_id = t.type_id) x
  where cardinality(x.ids) = 1
    and not exists (select 1 from public.kept_apart k where k.user_id = p_user and k.entity_id = x.ids[1] and k.name = t.s)
$$;
revoke all on function public.known_on_list(uuid, bigint) from public, anon, authenticated;

create function public.my_known(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x ->> 'name'), '[]') from (
    select jsonb_build_object('id', k.ours::text, 'name', e.canonical_name, 'type', t.key, 'typed', min(k.name)) as x
    from public.lists l cross join lateral public.known_on_list(auth.uid(), l.id) k
    join public.entities e on e.id = k.ours join public.entity_types t on t.id = e.entity_type_id
    where l.id = p_list and l.owner_id = auth.uid() group by k.ours, e.canonical_name, t.key) y
$$;

-- p_yes: these of ours are what I typed. p_no: these are not. What isn't on offer is ignored.
create function public.my_join_known(p_list bigint, p_yes bigint[], p_no bigint[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); l public.lists; k record; v_lists bigint[] := '{}'; v_more bigint[]; v_n integer := 0; x bigint;
begin
  l := public.own_list(p_list);
  insert into public.kept_apart (user_id, entity_id, type_id, name)
    select v_me, o.ours, e.entity_type_id, public.f_unaccent(o.name) from public.known_on_list(v_me, p_list) o join public.entities e on e.id = o.ours
    where o.ours = any(p_no) and not o.ours = any(p_yes) on conflict do nothing;

  for k in select * from public.known_on_list(v_me, p_list) o where o.ours = any(p_yes) loop
    if k.mine is null then
      -- Only words so far: the name gets the id, which links it (logs_keep_links).
      update public.logs g set fields = jsonb_set(g.fields, '{acts}', (
          select jsonb_agg(case when a.value ->> 'id' is null and public.f_unaccent(trim(a.value ->> 'name')) = public.f_unaccent(k.name)
            then a.value || jsonb_build_object('id', k.ours::text) else a.value end order by a.ordinality)
          from jsonb_array_elements(g.fields -> 'acts') with ordinality a))
        where g.user_id = v_me and jsonb_typeof(g.fields -> 'acts') = 'array'
          and exists (select 1 from jsonb_array_elements(g.fields -> 'acts') a
                      where a.value ->> 'id' is null and public.f_unaccent(trim(a.value ->> 'name')) = public.f_unaccent(k.name));
    else
      -- Somebody else uses it as well: then it isn't only theirs to join.
      continue when not public.is_my_thing(k.mine);
      select array_agg(list_id) into v_more from public.list_members where entity_id = k.mine;
      insert into public.list_members (list_id, entity_id, ordinal, rank, pinned, excluded, valid_from, valid_to, note)
        select list_id, k.ours, ordinal, rank, pinned, excluded, valid_from, valid_to, note from public.list_members where entity_id = k.mine
        on conflict (list_id, entity_id) do update set excluded = public.list_members.excluded and excluded.excluded,
          rank = coalesce(public.list_members.rank, excluded.rank), note = coalesce(public.list_members.note, excluded.note);
      insert into public.list_added (list_id, entity_id, user_id) select list_id, k.ours, user_id from public.list_added where entity_id = k.mine on conflict do nothing;
      delete from public.list_added where entity_id = k.mine;
      delete from public.list_members where entity_id = k.mine;
      update public.logs set entity_id = k.ours where entity_id = k.mine and user_id = v_me;
      -- An open page or a log that is still on its way may name the old one.
      insert into public.entity_merges (merged_id, surviving_id, merged_by, reason) values (k.mine, k.ours, v_me, 'own') on conflict (merged_id) do nothing;
      update public.entities set status = 'merged' where id = k.mine;
      v_lists := v_lists || v_more;
    end if;
    v_n := v_n + 1;
  end loop;

  for x in select distinct u from unnest(v_lists) u loop perform public.refresh_list(x); end loop;
  if v_n > 0 then perform public.recompute_user_progress(v_me); end if;
  return v_n;
end $$;
revoke all on function public.my_known(bigint), public.my_join_known(bigint, bigint[], bigint[]) from public, anon;
grant execute on function public.my_known(bigint), public.my_join_known(bigint, bigint[], bigint[]) to authenticated;
