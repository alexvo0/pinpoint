-- Search for things and lists, ignoring case and accents ("cordoba" finds "Córdoba").
create or replace function public.f_unaccent(text) returns text
language sql immutable parallel safe strict set search_path to ''
as $$ select extensions.unaccent('extensions.unaccent'::regdictionary, lower($1)) $$;

create index if not exists entities_name_unaccent_trgm on public.entities using gin (public.f_unaccent(canonical_name) extensions.gin_trgm_ops);
create index if not exists entity_aliases_unaccent_trgm on public.entity_aliases using gin (public.f_unaccent(alias) extensions.gin_trgm_ops);

-- Things whose name or alias contains the words, best match first; done = it counts for the signed-in person.
create or replace function public.search_things(p_q text, p_category text default null, p_limit int default 30)
returns jsonb
language sql stable set search_path to ''
as $$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  hit as (
    select e.id, max(extensions.word_similarity(q.s, public.f_unaccent(coalesce(a.alias, e.canonical_name)))) as score,
           bool_or(public.f_unaccent(e.canonical_name) like q.s || '%') as prefix
    from q, public.entities e
    left join public.entity_aliases a on a.entity_id = e.id and public.f_unaccent(a.alias) like '%' || (select s from q) || '%'
    where length(q.s) >= 2 and e.status = 'active'
      and (public.f_unaccent(e.canonical_name) like '%' || q.s || '%' or a.id is not null)
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
    group by e.id
  ),
  r as (select entity_id from public.my_reached_entities()),
  top as (
    select e.id, e.canonical_name, e.slug, t.key as type_key, coalesce(t2.key, t.key) as shown_key,
           r.entity_id is not null as done, h.score, h.prefix,
           (select min(c.natural_key) from public.containment_closure cc
              join public.entities c on c.id = cc.ancestor_id
              join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'country'
            where cc.descendant_id = e.id and cc.kind = 'geographic') as country
    from hit h
    join public.entities e on e.id = h.id
    join public.entity_types t on t.id = e.entity_type_id
    left join public.entity_types t2 on t2.id = t.shown_under_id
    left join r on r.entity_id = e.id
    where p_category is null or coalesce(t2.key, t.key) = p_category
    order by h.prefix desc, h.score desc, length(e.canonical_name), e.canonical_name
    limit least(greatest(p_limit, 1), 100)
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'slug', slug, 'type', type_key,
    'category', shown_key, 'done', done, 'country', country) order by prefix desc, score desc, length(canonical_name), canonical_name), '[]'::jsonb)
  from top
$$;

grant execute on function public.f_unaccent(text) to anon, authenticated;
grant execute on function public.search_things(text, text, int) to anon, authenticated;
