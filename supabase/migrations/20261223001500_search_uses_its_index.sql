-- Search was slow for everyone in the app (about 0.7 s, up to 2.7 s; signed-out requests stop at 3 s).
-- The back-end added a row rule to entities (drafts are hidden). Postgres may only use an index before such a rule
-- when the comparison is "leakproof", and LIKE is not, so every search read all 69,000 names. The same holds for
-- searching a list by place name. Found by the nightly review of 23 December 2026.
set lock_timeout = '5s';

-- The ids of active things that may match, straight from the name indexes. It runs as definer, so it returns ids only
-- and leaves out drafts itself; search_things() reads the things, and the row rules decide there as before.
create function public.search_candidates(p_q text) returns setof bigint
language sql stable security definer set search_path = '' rows 200 as $$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  w as (select array_agg('%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%' order by length(x) desc) as pats
        from q, unnest(regexp_split_to_array(q.s, '\s+')) x where length(x) >= 1)
  (select e.id from public.entities e, q, w
   where length(q.s) >= 2 and e.status = 'active'
     and public.f_unaccent(e.canonical_name) like w.pats[1]
     and public.f_unaccent(e.canonical_name) like coalesce(w.pats[2], w.pats[1])
     and public.f_unaccent(e.canonical_name) like all (w.pats)
   limit 4000)
  union
  (select a.entity_id from public.entity_aliases a join public.entities e on e.id = a.entity_id and e.status = 'active', q, w
   where length(q.s) >= 2 and public.f_unaccent(a.alias) like w.pats[1] limit 500);
$$;
revoke all on function public.search_candidates(text) from public, anon, authenticated;
grant execute on function public.search_candidates(text) to anon, authenticated;

create or replace function public.search_things(p_q text, p_category text default null, p_limit int default 30) returns jsonb
language sql stable set search_path = '' as $$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  w as (select array_agg(x) as words from q, unnest(regexp_split_to_array(q.s, '\s+')) x where length(x) >= 1),
  hit as (
    select e.id, e.canonical_name, e.slug, e.entity_type_id,
           extensions.word_similarity((select s from q), public.f_unaccent(e.canonical_name)) as score,
           starts_with(public.f_unaccent(e.canonical_name), (select s from q)) as prefix
    from public.entities e, w
    -- An array, so the candidates are looked up once and the things by id, whatever the planner guesses.
    where e.id = any (array(select public.search_candidates(p_q) where length(trim(p_q)) >= 2)) and e.status = 'active'
      and not exists (select 1 from unnest(w.words) x
                      where strpos(public.f_unaccent(e.canonical_name), x) = 0
                        and not exists (select 1 from public.entity_aliases a where a.entity_id = e.id and strpos(public.f_unaccent(a.alias), x) > 0))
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

-- Searching a list by place name. ~>=~ and ~<~ are what LIKE 'word%' means to the index, and they are leakproof.
do $$
declare
  body text := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  old text := $o$pe.name_key like qs.q || '%'$o$;
begin
  if strpos(body, old) = 0 then raise exception 'my_list_page has changed'; end if;
  execute replace(body, old, $n$pe.name_key ~>=~ qs.q and pe.name_key ~<~ (qs.q || chr(1114111))$n$);
end $$;

-- Nothing reads these: search goes by the unaccented names, pages by id. Together 18 MB, and every import kept them up to date.
drop index if exists public.entities_name_trgm;
drop index if exists public.entity_aliases_trgm;
drop index if exists public.entities_slug_idx;

-- Lists by maker, and the people named on a log: looked up on every profile and on every deleted log.
create index if not exists lists_owner_idx on public.lists (owner_id) where owner_id is not null;
create index if not exists log_companions_log_idx on public.log_companions (log_id);
create index if not exists log_companions_companion_idx on public.log_companions (companion_user_id) where companion_user_id is not null;
