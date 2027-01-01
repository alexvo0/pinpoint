-- Searching looked through every thing we know since ski areas can be searched too (31 Dec 2026): 173,000 blocks and
-- 1.4 to 8 seconds, so it often ran out of time. Two lists of numbers put together with || beside e.id keep the row
-- rules off the index. Now each number that was found is looked up by itself: about 1,500 blocks, 0.06 seconds.
create or replace function public.search_things(p_q text, p_category text default null, p_limit integer default 30)
returns jsonb language sql stable set search_path to '' as $$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  w as (select array_agg(x) as words from q, unnest(regexp_split_to_array(q.s, '\s+')) x where length(x) >= 1),
  said as materialized (select public.said_candidates(p_q) as id),
  found as materialized (
    select public.search_candidates(p_q) as id where length(trim(p_q)) >= 2
    union
    select id from said
  ),
  hit as (
    select e.id, e.canonical_name, e.slug, e.entity_type_id,
           extensions.word_similarity((select s from q), public.f_unaccent(e.canonical_name)) as score,
           starts_with(public.f_unaccent(e.canonical_name), (select s from q)) as prefix
    -- offset 0: looks up each number that was found, whatever the planner guesses. Never put arrays together here.
    from found f cross join lateral (select x.id, x.canonical_name, x.slug, x.entity_type_id, x.status from public.entities x where x.id = f.id offset 0) e, w
    where e.status = 'active'
      and (e.id in (select id from said) or not exists (select 1 from unnest(w.words) x
                      where strpos(public.f_unaccent(e.canonical_name), x) = 0
                        and not exists (select 1 from public.entity_aliases a where a.entity_id = e.id and strpos(public.f_unaccent(a.alias), x) > 0)))
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
  ),
  typed as (
    select h.*, t.key as type_key, coalesce(t2.key, t.key) as shown_key
    from hit h join public.entity_types t on t.id = h.entity_type_id
    left join public.entity_types t2 on t2.id = t.shown_under_id
    where p_category is null or coalesce(t2.key, t.key) = p_category
    order by h.prefix desc, h.score desc, length(h.canonical_name), h.canonical_name, h.id
    limit least(greatest(p_limit, 1), 100)
  ),
  r as materialized (select entity_id from public.my_reached_entities())
  select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'slug', slug, 'type', type_key,
    'category', shown_key, 'done', exists (select 1 from r where r.entity_id = typed.id),
    'country', coalesce((select min(c.natural_key) from public.containment_closure cc
                  join public.entities c on c.id = cc.ancestor_id
                  join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
                where cc.descendant_id = typed.id and cc.kind = 'geographic'),
      (select case when jsonb_array_length(tc) = 1 then tc -> 0 ->> 'code' end from public.thing_countries(typed.id) tc)))
    order by prefix desc, score desc, length(canonical_name), canonical_name, typed.id), '[]'::jsonb)
  from typed
$$;
