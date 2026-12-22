set lock_timeout = '5s';
-- Every word must match before the cap, so 'mcdonalds amsterdam' finds what 'amsterdam mcdonalds' finds.
-- The two longest words use the trigram index together; the rest filter.
create or replace function public.search_things(p_q text, p_category text default null, p_limit integer default 30)
 returns jsonb
 language sql stable set search_path to ''
as $function$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  w as (select array_agg(x order by length(x) desc) as words,
               array_agg('%' || x || '%') as pats
        from q, unnest(regexp_split_to_array(q.s, '\s+')) x where length(x) >= 1),
  cand as (
    (select e.id from public.entities e, q, w
     where length(q.s) >= 2
       and public.f_unaccent(e.canonical_name) like '%' || w.words[1] || '%'
       and public.f_unaccent(e.canonical_name) like '%' || coalesce(w.words[2], w.words[1]) || '%'
       and public.f_unaccent(e.canonical_name) like all (w.pats)
     limit 4000)
    union
    (select a.entity_id from public.entity_aliases a, q, w
     where length(q.s) >= 2 and public.f_unaccent(a.alias) like '%' || w.words[1] || '%' limit 500)
  ),
  hit as (
    select e.id, e.canonical_name, e.slug, e.entity_type_id,
           extensions.word_similarity((select s from q), public.f_unaccent(e.canonical_name)) as score,
           public.f_unaccent(e.canonical_name) like (select s from q) || '%' as prefix
    from cand join public.entities e on e.id = cand.id, w
    where e.status = 'active'
      and not exists (select 1 from unnest(w.words) x
                      where public.f_unaccent(e.canonical_name) not like '%' || x || '%'
                        and not exists (select 1 from public.entity_aliases a where a.entity_id = e.id and public.f_unaccent(a.alias) like '%' || x || '%'))
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
  ),
  typed as (
    select h.*, t.key as type_key, coalesce(t2.key, t.key) as shown_key
    from hit h join public.entity_types t on t.id = h.entity_type_id
    left join public.entity_types t2 on t2.id = t.shown_under_id
    where p_category is null or coalesce(t2.key, t.key) = p_category
    order by h.prefix desc, h.score desc, length(h.canonical_name), h.canonical_name
    limit least(greatest(p_limit, 1), 100)
  ),
  r as (select entity_id from public.my_reached_entities())
  select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'slug', slug, 'type', type_key,
    'category', shown_key, 'done', exists (select 1 from r where r.entity_id = typed.id),
    'country', (select min(c.natural_key) from public.containment_closure cc
                  join public.entities c on c.id = cc.ancestor_id
                  join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'country'
                where cc.descendant_id = typed.id and cc.kind = 'geographic'))
    order by prefix desc, score desc, length(canonical_name), canonical_name), '[]'::jsonb)
  from typed
$function$;
