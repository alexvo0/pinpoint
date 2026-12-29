-- "Lion King" on a spreadsheet of musicals came in as a new one beside our "The Lion King" (Alex, 29 Dec 2026). The film has
-- "Lion King" as another name, so something was found, and then nobody looked for a name that only comes close.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- When a name is found, `like` holds what has it with or without "The" in front. The app looks there only when nothing with
-- exactly that name fits the list, so a film never hides a musical.
select pg_temp.put_in('public.my_match(text[])', $a$'like', case when x.found is null then y.found end)$a$, $a$'like', case when x.found is null then y.found else z.found end)$a$);
select pg_temp.put_in('public.my_match(text[])', $a$        order by sim desc, length(e.canonical_name), e.id limit 3) h) y on true);$a$,
$a$        order by sim desc, length(e.canonical_name), e.id limit 3) h) y on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('id', h.id::text, 'name', h.canonical_name, 'type', h.key, 'country', public.entity_country_codes(h.id) ->> 0) order by h.id) as found from (
        select e.id, e.canonical_name, t.key from public.entities e join public.entity_types t on t.id = e.entity_type_id
        where x.found is not null and e.name_key = any (array['the ' || n.s, regexp_replace(n.s, '^the ', '')]) and e.name_key <> n.s and e.status = 'active'
        order by e.id limit 8) h) z on true);$a$);

-- A play typed on a list of musicals was made a musical, so it was never offered our play of that name. Now the kinds of
-- one category are looked through (Theatre: musicals and plays), its own kind first.
select pg_temp.put_in('public.known_on_list(uuid,bigint)', $a$, regexp_replace(t.s, '^the ', '')] as all_s from typed t)$a$,
  $a$, regexp_replace(t.s, '^the ', '')] as all_s,
      (select array_agg(k.id) from public.entity_types k join public.entity_types o on o.id = t.type_id
        where k.id = o.id or k.primitive = o.primitive and coalesce(k.shown_under_id, k.id) = coalesce(o.shown_under_id, o.id)) as kinds from typed t)$a$);
select pg_temp.put_in('public.known_on_list(uuid,bigint)', $a$select i.id, case when i.name_key = t.s then 0 else 1 end as o$a$,
  $a$select i.id, case when i.name_key = t.s then 0 else 1 end + case when i.entity_type_id = t.type_id then 0 else 3 end as o$a$);
select pg_temp.put_in('public.known_on_list(uuid,bigint)', $a$select a.entity_id, 2 from$a$, $a$select a.entity_id, 2 + case when i.entity_type_id = t.type_id then 0 else 3 end from$a$);
select pg_temp.put_in('public.known_on_list(uuid,bigint)', $a$i.entity_type_id = t.type_id
$a$, $a$i.entity_type_id = any (t.kinds)
$a$);
