-- The back-end was slow and sometimes failed (29 Dec 2026). What its pages ask read far more than they show:
--   admin_entity()   the cities of one thing were looked for by going through every thing there is (888,000 blocks for a country);
--   admin_drafts()   worked out the state of all things on lists that went live long ago, to find that nothing is open there;
--   admin_draft()    and what else shows or counts the things of a waiting list fetched each of them by its number, several times over;
--   admin_lists()    read every thing on every list, to count them;
--   admin_find(), admin_doubles()  took the accents off every name again, while name_key has them off already.
-- The answers stay the same. Changed inside the functions as they are now, so other changes to them stay.

-- What may still be open on a list: hardly ever anything once it is live.
create index list_draft_things_maybe_open on public.list_draft_things (draft_id, grp) where not done and grp is not null and answer is null;

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.put_in('public.admin_entity(bigint)', $a$from public.entities c
        where public.entity_cities(e.id) || coalesce(e.overrides -> 'cities', '[]') ? c.id::text)$a$,
  $b$from public.entities c
        where c.id in (select x::bigint from jsonb_array_elements_text(public.entity_cities(e.id) || coalesce(e.overrides -> 'cities', '[]')) x))$b$);

select pg_temp.put_in('public.admin_drafts()', 'join public.list_draft_things t on t.id = s.id) n', 'join (select * from public.list_draft_things z where z.draft_id = d.id offset 0) t on t.id = s.id) n');
select pg_temp.put_in('public.admin_drafts()', 'from public.list_drafts d
', $b$from (select w.* from public.list_drafts w
      -- Live and nothing left to answer: known from an index, without working out all its things.
      where w.status <> 'live' or (w.kind = 'new' and exists (select 1 from public.list_draft_things o
        where o.draft_id = w.id and not o.done and o.grp is not null and o.answer is null and coalesce(w.answers -> 'groups' ->> o.grp, '') not in ('on', 'off') offset 0)) offset 0) d
$b$);
-- The things of a draft in one go and then side by side with their states. offset 0: never one by one by their number, which the
-- database chooses because it expects few to be "on".
select pg_temp.put_in(f::regprocedure, 'join public.list_draft_things t on t.id = x.id', 'join (select * from public.list_draft_things z where z.draft_id = p_id offset 0) t on t.id = x.id')
from unnest(array['public.admin_draft(bigint)', 'public.admin_draft_things(bigint,text,text,integer,integer)', 'public.admin_draft_points(bigint)', 'public.admin_draft_step(bigint,integer)']) f;
select pg_temp.put_in('public.draft_place(public.list_drafts,integer)', 'join public.list_draft_things t on t.id = x.id', 'join (select * from public.list_draft_things z where z.draft_id = d.id offset 0) t on t.id = x.id');

select pg_temp.put_in('public.admin_lists(text,text,integer,integer)', $a$select count(*) as things, count(*) filter (where e.lat is null and et.primitive = 'place' and et.key not in ('continent', 'country')) as no_place
        from public.list_members m join public.entities e on e.id = m.entity_id join public.entity_types et on et.id = e.entity_type_id
        where m.list_id = b.id and not m.excluded
          and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)) n$a$,
  $b$select coalesce((select s.members from public.list_sizes s where s.list_id = b.id), 0)
          - (select count(distinct w.entity_id) from public.list_waiting w join public.list_members m on m.list_id = w.list_id and m.entity_id = w.entity_id and not m.excluded where w.list_id = b.id) as things,
        (select count(*) from public.list_members m join public.entities e on e.id = m.entity_id join public.entity_types et on et.id = e.entity_type_id
          where m.list_id = b.id and not m.excluded and m.lat is null and e.lat is null and et.primitive = 'place' and et.key not in ('continent', 'country')
            and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)
            -- A list of films or cars has no places to look for.
            and exists (select 1 from public.list_types ty join public.entity_types p on p.id = ty.entity_type_id and p.primitive = 'place' and p.key not in ('continent', 'country') where ty.list_id = b.id)) as no_place) n$b$);

select pg_temp.put_in('public.admin_doubles(bigint)', 'public.f_unaccent(d.canonical_name) = public.f_unaccent(e.canonical_name)', 'd.name_key = e.name_key');

-- Things of one name always come in the same order.
select pg_temp.put_in('public.admin_doubles(bigint)', 'order by 3 limit 50', 'order by 3, 1, 2 limit 50');

select pg_temp.put_in('public.admin_find(text,text)', $a$(public.f_unaccent(e.canonical_name) like '%' || s || '%'$a$, $b$(e.name_key like '%' || s || '%'$b$);
select pg_temp.put_in('public.admin_find(text,text)', $a$public.f_unaccent(e.canonical_name) like s || '%' as pre$a$, $b$e.name_key like s || '%' as pre$b$);
select pg_temp.put_in('public.admin_find(text,text)', 'order by pre desc, length(e.canonical_name) limit 20', 'order by pre desc, length(e.canonical_name), e.canonical_name, e.id limit 20');
select pg_temp.put_in('public.admin_find(text,text)', 'length(h.canonical_name), h.canonical_name)', 'length(h.canonical_name), h.canonical_name, h.id)');
