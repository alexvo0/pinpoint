-- Two things that kept the database busy (nightly check, 30 Dec 2026).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- "We know this one by now" on a list of your own took four to eight seconds as soon as there was one: the database expects a
-- thousand answers from a function, so it read every thing we have, category by category, to find the name of a few.
-- offset 0 keeps it a lookup per answer.
create or replace function public.my_known(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x ->> 'name'), '[]') from (
    select jsonb_build_object('id', k.ours::text, 'name', e.canonical_name, 'type', e.key, 'typed', min(k.name)) as x
    from public.lists l cross join lateral public.known_on_list(auth.uid(), l.id) k
    cross join lateral (select i.canonical_name, t.key from public.entities i join public.entity_types t on t.id = i.entity_type_id where i.id = k.ours offset 0) e
    where l.id = p_list and l.owner_id = auth.uid() group by k.ours, e.canonical_name, e.key) y
$$;
-- The same for what stands on the list.
select pg_temp.put_in('public.known_on_list(uuid,bigint)', $a$from public.list_members m join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id$a$,
  $a$from public.list_members m cross join lateral (select i.id, i.entity_type_id, i.canonical_name, i.status, i.created_by from public.entities i where i.id = m.entity_id offset 0) e join public.entity_types t on t.id = e.entity_type_id$a$);

-- Every slow answer was a question of its own to write that down, so just when the database had a hard time it got up to
-- seventy more of them in five minutes. Now a server sends its notes together. note_slip() stays for the app of before.
create function public.note_slips(p_notes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare n record;
begin
  if jsonb_typeof(p_notes) is distinct from 'array' then return; end if;
  for n in select x.value ->> 'what' as what, x.value -> 'ms' as ms, x.value ->> 'why' as why from jsonb_array_elements(p_notes) with ordinality x where x.ordinality <= 50 loop
    if n.what is not null and jsonb_typeof(n.ms) = 'number' then
      perform public.note_slip(n.what, least(greatest((n.ms #>> '{}')::numeric, -1), 600000)::integer, n.why);
    end if;
  end loop;
end $$;
revoke all on function public.note_slips(jsonb) from public;
grant execute on function public.note_slips(jsonb) to anon, authenticated;
-- And these notes don't count among the answers either.
select pg_temp.put_in('public.health_calls()', $a$x.w <> 'note_slip'$a$, $a$x.w not in ('note_slip', 'note_slips')$a$);
