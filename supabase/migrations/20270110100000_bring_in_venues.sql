-- A spreadsheet also says where somebody saw something and who came along (Alex, 29 Dec 2026: a list of musicals with their
-- theatres). A theatre we know is linked, any other stays the words of the file.

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- What a theatre in a file can be: [{name, city}] gives the same rows with `found`. With a city only what is there; pickVenue() chooses.
create function public.my_match_venues(p_rows jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 25 then raise exception 'At most 25 places at a time'; end if;
  return (
    with asked as materialized (
      select r.o, left(r.x ->> 'name', 120) as name, left(r.x ->> 'city', 80) as city, public.f_unaccent(trim(left(r.x ->> 'city', 80))) as town,
        -- "Theatre" is in thousands of names and in every spelling, so it is not what we look for.
        public.f_unaccent(coalesce(nullif(trim(regexp_replace(left(r.x ->> 'name', 120), '\m(the|theath?(re|er))\M', ' ', 'gi')), ''), r.x ->> 'name')) as s
      from jsonb_array_elements(p_rows) with ordinality r(x, o) where trim(coalesce(r.x ->> 'name', '')) <> ''
    ), towns as materialized (
      select a.o, public.resolve_entity(c.id) as id from asked a join public.entities c on public.f_unaccent(c.canonical_name) = a.town
        join public.entity_types t on t.id = c.entity_type_id and t.key = 'city' where a.town <> '' and c.status = 'active'
      union
      select a.o, public.resolve_entity(c.id) from asked a join public.entity_aliases n on public.f_unaccent(n.alias) = a.town join public.entities c on c.id = n.entity_id
        join public.entity_types t on t.id = c.entity_type_id and t.key = 'city' where a.town <> '' and c.status = 'active'
    )
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', a.name, 'city', a.city, 'found', f.found)) order by a.o), '[]')
    from asked a left join lateral (
      select jsonb_agg(jsonb_build_object('id', h.id::text, 'name', h.canonical_name, 'type', h.key, 'city', h.city, 'also', h.also, 'shows', h.shows) order by h.sim desc, h.id) as found from (
        select e.id, e.canonical_name, t.key, w.city, n.also, n.sim,
            -- Two theatres of one name in a city: the one where musicals are.
            exists (select 1 from public.log_choices k where k.field_key = 'venue' and k.wikidata = e.attributes ->> 'wikidata' and k.wikidata is not null) as shows
        from (
          select x.id, max(x.sim) as sim, array_agg(x.was) filter (where x.was is not null) as also from (
            select i.id, extensions.word_similarity(a.s, public.f_unaccent(i.canonical_name)) as sim, null as was from public.entities i
              where a.s operator(extensions.<%) public.f_unaccent(i.canonical_name)
            union all
            select l.entity_id, extensions.word_similarity(a.s, public.f_unaccent(l.alias)), l.alias from public.entity_aliases l
              where a.s operator(extensions.<%) public.f_unaccent(l.alias)) x
          group by x.id) n
        join public.entities e on e.id = n.id and (e.status = 'active' or e.status in ('draft', 'unchecked') and e.created_by = me)
        join public.entity_types t on t.id = e.entity_type_id and t.primitive = 'place' and t.key not in ('continent', 'country', 'territory', 'state', 'city', 'whs_component', 'mcdonalds', 'airport')
        left join lateral (
          select c.id, c.canonical_name as city from public.containment_closure cc join public.entities c on c.id = cc.ancestor_id
            join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
            where cc.descendant_id = e.id and cc.kind = 'geographic' and cc.depth > 0 order by exists (select 1 from towns b where b.o = a.o and b.id = c.id) desc, cc.depth, c.id limit 1) w on true
        where not exists (select 1 from towns b where b.o = a.o) and a.town is null or exists (select 1 from towns b where b.o = a.o and b.id = w.id)
        order by n.sim desc, t.key = 'stadium' desc, e.id limit 12) h) f on true);
end $$;

/* A log that only says when, how many stars, where and with whom, so it can go along with many others. */
create or replace function public.is_plain_log(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p ->> 'status', 'logged') = 'logged' and coalesce(p ->> 'visibility', 'friends') = 'friends' and coalesce(p ->> 'mode', 'default') = 'default'
    and p ->> 'note' is null and p ->> 'price' is null and coalesce(p -> 'fields', '{}') - 'venue' = '{}'
    and coalesce(jsonb_typeof(p -> 'fields' -> 'venue'), 'object') = 'object' and coalesce(jsonb_typeof(p -> 'with'), 'array') = 'array'
$$;

-- Many logs at once: [{entity, on, precision, rating, fields, with}]. What somebody filled in here stays; what is empty is filled.
create or replace function public.my_log_many(p_rows jsonb) returns int
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid(); g record; v_same bigint; v_free bigint; v_any boolean; v_wish bigint; v_log bigint; n int := 0;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'At most 2,000 at a time'; end if;
  perform pg_advisory_xact_lock(hashtextextended('many logs' || me::text, 0));
  for g in
    select r.thing, r.day, r.prec, max(r.stars) as stars, not t.repeatable as once,
      coalesce((array_agg(r.said order by r.o) filter (where r.said is not null))[1], '{}') as said, (array_agg(r.people order by r.o) filter (where r.people <> '[]'))[1] as people
    from (select o, public.resolve_entity((x ->> 'entity')::bigint) as thing, (x ->> 'on')::date as day, (x ->> 'rating')::smallint as stars,
        case when jsonb_typeof(x -> 'fields' -> 'venue') = 'object' then jsonb_build_object('venue', x -> 'fields' -> 'venue') end as said,
        case when jsonb_typeof(x -> 'with') = 'array' then x -> 'with' end as people,
        case when x ->> 'on' is null then 'unknown' else coalesce(x ->> 'precision', 'day') end::public.date_precision as prec
      from jsonb_array_elements(p_rows) with ordinality y(x, o)) r
    join public.entities e on e.id = r.thing and (e.status in ('active', 'unchecked') or e.status = 'draft' and e.created_by = me)
    join public.entity_types t on t.id = e.entity_type_id
    group by r.thing, r.day, r.prec, t.repeatable
    -- What happens once keeps the last date; a line without a date comes after those with one, which already say it.
    order by r.thing, r.day desc nulls last
  loop
    v_same := null; v_free := null; v_any := false; v_wish := null; v_log := null;
    select min(l.id) filter (where l.status = 'logged' and l.occurred_on is not distinct from g.day and l.occurred_precision = g.prec),
        min(l.id) filter (where l.status = 'logged' and (g.once or l.occurred_on is null and (l.rating is null or l.rating = g.stars) and coalesce(l.note, '') = '' and l.fields - 'saw' = '{}')),
        coalesce(bool_or(l.status = 'logged'), false), min(l.id) filter (where l.status = 'wishlisted')
      into v_same, v_free, v_any, v_wish from public.logs l where l.user_id = me and l.entity_id = g.thing;
    if v_same is not null then
      update public.logs l set rating = coalesce(l.rating, g.stars), fields = g.said || l.fields, updated_at = now()
        where l.id = v_same and (l.rating is null and g.stars is not null or g.said || l.fields <> l.fields);
      v_log := v_same;
    elsif v_any and g.day is null then
      update public.logs set rating = g.stars, updated_at = now() where g.stars is not null and rating is null
        and id = (select l.id from public.logs l where l.user_id = me and l.entity_id = g.thing and l.status = 'logged' order by l.occurred_on desc nulls last, l.id desc limit 1);
    elsif coalesce(v_free, v_wish) is not null then
      v_log := coalesce(v_free, v_wish);
      update public.logs set status = 'logged', rating = coalesce(rating, g.stars), fields = g.said || fields, updated_at = now(),
          occurred_precision = case when occurred_on is null then g.prec else occurred_precision end, occurred_on = coalesce(occurred_on, g.day)
        where id = v_log;
      n := n + 1;
    else
      insert into public.logs (user_id, entity_id, status, occurred_on, occurred_precision, rating, fields) values (me, g.thing, 'logged', g.day, g.prec, g.stars, g.said) returning id into v_log;
      n := n + 1;
    end if;
    if v_log is not null and g.people is not null and not exists (select 1 from public.log_companions where log_id = v_log) then
      insert into public.log_companions (log_id, companion_name)
        select v_log, left(trim(x.name), 80) from jsonb_array_elements_text(g.people) with ordinality x(name, nr) where trim(x.name) <> '' order by x.nr limit 20;
    end if;
    delete from public.logs where user_id = me and entity_id = g.thing and status = 'wishlisted';
  end loop;
  return n;
end $$;

-- On your own list these are asked from then on, unless its things ask them already.
select pg_temp.put_in('public.my_bring_in(bigint,jsonb)', '  return v_put;', '  if l.owner_id = auth.uid() then
    insert into public.list_log_fields (list_id, field_key, placement, position)
      select p_list, d.key, d.place, d.pos from (values (''venue'', ''first'', 21), (''companions'', ''button'', 23)) d(key, place, pos)
      where exists (
        select 1 from jsonb_array_elements(v_rows) x join public.entities e on e.id = (x ->> ''entity'')::bigint
        where case d.key when ''venue'' then x -> ''fields'' ? ''venue'' else x -> ''with'' <> ''[]'' end
          and not exists (select 1 from public.entity_type_log_fields f where f.entity_type_id = e.entity_type_id and f.field_key = d.key))
      on conflict (list_id, field_key) do nothing;
  end if;
  return v_put;');

revoke all on function public.my_match_venues(jsonb) from public, anon, authenticated;
grant execute on function public.my_match_venues(jsonb) to authenticated;
