-- Which ski area a resort belongs to: Verbier and Nendaz are both in 4 Vallées (Alex, 31 Dec 2026: "at least as info, filter and
-- search term"). `attributes.ski_areas`, more than one where a small area is part of a larger pass. It only filters: nobody
-- follows an area by itself. The areas come with an update of the list in the back-end; this makes the app understand them.
-- Light: nothing here goes through the catalogue.
set local lock_timeout = '8s';

-- Old, new, old, new.
create or replace function pg_temp.put_all_in(p_fn regprocedure, variadic p_steps text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); i int;
begin
  for i in 1 .. cardinality(p_steps) by 2 loop
    if strpos(d, p_steps[i]) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_steps[i]; end if;
    d := replace(d, p_steps[i], p_steps[i + 1]);
  end loop;
  execute d;
end $$;

-- What a thing says of itself on a row, and what it is found by: only for a fact that is a name people know.
alter table public.category_facts add column said boolean not null default false;
-- What else people call a type ("Three Valleys"), with commas.
alter table public.category_types add column also text;

insert into public.category_facts (entity_type_id, key, own_name, many, follow_only, said)
  select id, 'ski_areas', '{}', true, '{}', true from public.entity_types where key = 'ski_resort' on conflict do nothing;
insert into public.category_types (entity_type_id, key, value, name, also)
  select t.id, 'ski_areas', lower(v.name), v.name, v.also from public.entity_types t cross join (values
    ('4 Vallées', 'Four Valleys, Quatre Vallées'), ('Andermatt-Sedrun-Disentis', 'SkiArena'), ('Campiglio Dolomiti di Brenta', 'Pinzolo'),
    ('Dolomiti Superski', 'Dolomites'), ('Grand Tourmalet', 'Barèges, Pic du Midi'), ('Les 3 Vallées', 'Three Valleys, Trois Vallées'),
    ('Matterhorn Ski Paradise', 'Valtournenche'), ('Mondolè Ski', 'Frabosa Soprana'), ('Sellaronda', 'Sella Ronda'),
    ('Ski Juwel', 'Alpbachtal Wildschönau'), ('Skicircus', 'Leogang Fieberbrunn'), ('SkiWelt', 'Wilder Kaiser Brixental'),
    ('Skiworld Ahrntal', 'Speikboden'), ('Snow Space Salzburg', 'Wagrain'), ('Steinplatte-Winklmoosalm', 'Waidring'),
    ('Three Peaks Dolomites', '3 Zinnen, Drei Zinnen, Tre Cime'), ('Tignes–Val d''Isère', 'Espace Killy'), ('Tres Valles', 'El Colorado'),
    ('Via Lattea', 'Milky Way, Voie Lactée, Sansicario'), ('Zell am See-Kaprun', 'Schmittenhöhe, Kitzsteinhorn')) v(name, also)
  where t.key = 'ski_resort' on conflict (entity_type_id, key, value) do update set also = excluded.also;

-- Things in something that is called this: "4 vallees", "three valleys", "verbier 4 vallees". Every word begins a word of its name
-- or stands in the name of the thing, and one of four letters or more has to be of the area, so "val" or "ski" gives nothing.
create function public.said_candidates(p_q text) returns setof bigint
language plpgsql stable security definer rows 20 set search_path = '' as $$
declare
  w text[] := array(select x from regexp_split_to_table(public.f_unaccent(left(coalesce(p_q, ''), 80)), '[^[:alnum:]]+') x where x <> '' and x not in ('the', 'les', 'ski', 'area', 'resort', 'resorts'));
begin
  if cardinality(w) > 8 or not exists (select 1 from unnest(w) x where length(x) >= 4) then return; end if;
  return query
    select distinct e.id
    from public.category_facts f
    join public.category_types t on t.entity_type_id = f.entity_type_id and t.key = f.key
    cross join lateral (select regexp_split_to_array(public.f_unaccent(concat_ws(' ', t.name, t.also)), '[^[:alnum:]]+') as called) c
    cross join lateral (
      select coalesce(array_agg(x) filter (where not hit), '{}') as rest, coalesce(bool_or(hit and length(x) >= 4), false) as means
      from (select x, exists (select 1 from unnest(c.called) y where starts_with(y, x)) as hit from unnest(w) x) h) m
    join public.list_member_places p on p.place_id = t.id
    join public.entities e on e.id = p.entity_id and e.status = 'active'
    where f.said and m.means
      and not exists (select 1 from unnest(m.rest) x where strpos(e.name_key, x) = 0
        and not exists (select 1 from public.entity_aliases a where a.entity_id = e.id and strpos(public.f_unaccent(a.alias), x) > 0));
end $$;
revoke all on function public.said_candidates(text) from public;
grant execute on function public.said_candidates(text) to anon, authenticated;

-- In the search of the app: beside what has these words in its own name, and after it.
select pg_temp.put_all_in('public.search_things(text,text,int)', 'from public.entities e, w
', 'from public.entities e, w, (select array(select public.said_candidates(p_q)) as ids) said
',
  $a$where length(trim(p_q)) >= 2)) and e.status = 'active'
      and not exists (select 1 from unnest(w.words) x$a$, $a$where length(trim(p_q)) >= 2) || said.ids) and e.status = 'active'
      and (e.id = any (said.ids) or not exists (select 1 from unnest(w.words) x$a$,
  $a$and strpos(public.f_unaccent(a.alias), x) > 0))
      and not exists (select 1 from public.entity_merges$a$, $a$and strpos(public.f_unaccent(a.alias), x) > 0)))
      and not exists (select 1 from public.entity_merges$a$);

-- Behind the plus.
select pg_temp.put_all_in('public.my_log_things(text,double precision,double precision)', 'from public.entities e, words
', 'from public.entities e, words, (select array(select public.said_candidates((select s from q)) where (select typed from mode)) as ids) said
',
  $a$select public.search_candidates((select s from q)) where (select typed from mode)
$a$, $a$select public.search_candidates((select s from q)) where (select typed from mode)
        union all select unnest(said.ids)
$a$,
  'and not exists (select 1 from unnest(words.w) x where strpos(e.name_key, x) = 0', 'and (e.id = any (said.ids) or not exists (select 1 from unnest(words.w) x where strpos(e.name_key, x) = 0',
  $a$and strpos(public.f_unaccent(a.alias), x) > 0))
      and not exists (select 1 from public.entity_merges$a$, $a$and strpos(public.f_unaccent(a.alias), x) > 0)))
      and not exists (select 1 from public.entity_merges$a$);

-- In the search of a list: my_list_page() and my_long_list_page() both ask this one.
select pg_temp.put_all_in('public.list_place_and_name(bigint,text,bigint[])', 'return query select t from public.address_candidates(',
  'return query select t from public.said_candidates(p_q) t where p_only is null or t = any (p_only);
  return query select t from public.address_candidates(');

-- What they say on a row and below the name on their own page, the smallest area first: "Sellaronda, Dolomiti Superski".
select pg_temp.put_all_in('public.said_on_things()', $a$select jsonb_build_object('lists',$a$, $a$select jsonb_build_object('facts', coalesce((
      select jsonb_object_agg(x.entity_id, x.names) from (
        select y.entity_id, jsonb_agg(y.name order by y.n, y.name) as names from (
          select distinct p.entity_id, t.name, (select max(c.members) from public.list_place_counts c where c.place_id = t.id) as n
          from public.category_facts f join public.category_types t on t.entity_type_id = f.entity_type_id and t.key = f.key
          join public.list_member_places p on p.place_id = t.id where f.said) y
        group by y.entity_id) x), '{}'), 'lists',$a$);

-- A type is also found by its other names: "Three Valleys".
select pg_temp.put_all_in('public.explore_lists()', $a$public.can_track_type(l.yours_first, t.entity_type_id, f.follow_only is not null, n.members)) order by$a$,
  $a$public.can_track_type(l.yours_first, t.entity_type_id, f.follow_only is not null, n.members), t.also) order by$a$);

-- When the update of the list went live before this.
select public.refresh_types(array(select e.id from public.entities e where e.entity_type_id = (select id from public.entity_types where key = 'ski_resort') and e.attributes ? 'ski_areas'));
