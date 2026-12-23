-- The reason beside a tick that comes from another log is the most telling one, not just the newest log inside it:
-- for Europe a country you logged, not a McDonald's. The order is the same on a list, on the map and in the explanation:
-- 1. what kind of thing it is (entity_types.reason_rank, low first), 2. the nearest step inside,
-- 3. a log with a date before one without, newest first, 4. the newest log.
-- Only things somebody logged themselves are ever named, never one that is only linked itself.
set lock_timeout = '8s';

alter table public.entity_types add column reason_rank smallint not null default 50;
comment on column public.entity_types.reason_rank is
  'How well a thing of this category explains a tick on something around it: low goes first. 50 = nothing special; chains go last.';

update public.entity_types t set reason_rank = v.rank
from (values ('continent', 10), ('country', 10), ('territory', 10), ('city', 20), ('whs', 30), ('wonder', 30), ('national_park', 35),
             ('whs_component', 40), ('other', 70), ('restaurant', 70), ('mcdonalds', 90)) v(key, rank)
where t.key = v.key;

-- The list page: as it is live, with only the choice of the name changed.
do $$
declare
  d text := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  c record;
begin
  for c in select * from (values
    ('max(l.created_at) filter (where l.status = ''logged'') as last_at,',
     'max(l.created_at) filter (where l.status = ''logged'') as last_at,
           max(l.occurred_on) filter (where l.status = ''logged'') as last_on,'),
    ('your newest log inside it, and', 'your most telling log inside it (entity_types.reason_rank), and'),
    ('(array_agg(i.canonical_name order by m.last_at desc, i.id))[1] as name',
     '(array_agg(i.canonical_name order by it.reason_rank, cc.depth, m.last_on desc nulls last, m.last_at desc, i.id))[1] as name'),
    ('join public.entities i on i.id = m.entity_id
    where p.done and not p.logged',
     'join public.entities i on i.id = m.entity_id
    join public.entity_types it on it.id = i.entity_type_id
    where p.done and not p.logged')) v(was, now)
  loop
    if strpos(d, c.was) = 0 then raise exception 'my_list_page has changed: %', c.was; end if;
    d := replace(d, c.was, c.now);
  end loop;
  execute d;
end $$;

-- The pop-up on the map, the same way.
do $$
declare
  d text := pg_get_functiondef('public.my_list_things(bigint,bigint[])'::regprocedure);
  c record;
begin
  for c in select * from (values
    ('max(l.created_at) as last_at', 'max(l.created_at) as last_at, max(l.occurred_on) as last_on'),
    ('max(m.last_at) as last_at', 'max(m.last_at) as last_at, max(m.last_on) as last_on, min(cc.depth) as depth'),
    ('order by h.last_at desc, i.id', 'order by it.reason_rank, h.depth, h.last_on desc nulls last, h.last_at desc, i.id'),
    ('join public.entities i on i.id = h.inner_id',
     'join public.entities i on i.id = h.inner_id join public.entity_types it on it.id = i.entity_type_id')) v(was, now)
  loop
    if strpos(d, c.was) = 0 then raise exception 'my_list_things has changed: %', c.was; end if;
    d := replace(d, c.was, c.now);
  end loop;
  execute d;
end $$;

-- The explanation, and the line on a thing's own page.
create or replace function public.my_through(p_entity_id bigint, p_limit int default 20)
returns jsonb
language sql stable set search_path to ''
as $$
  with mine as (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id, max(l.created_at) as last_at, max(l.occurred_on) as last_on
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    where l.user_id = (select auth.uid()) and l.status = 'logged'
    group by 1
  ),
  inside as (
    select m.entity_id, m.last_at, m.last_on, min(cc.depth) as depth
    from mine m
    join public.containment_closure cc on cc.descendant_id = m.entity_id and cc.ancestor_id = p_entity_id
    where m.entity_id <> p_entity_id
    group by 1, 2, 3
  ),
  hit as (
    select e.id, e.canonical_name, e.slug, t.key as type_key, extract(year from i.last_on)::int as year,
           row_number() over (order by t.reason_rank, i.depth, i.last_on desc nulls last, i.last_at desc, e.id) as pos
    from inside i
    join public.entities e on e.id = i.entity_id
    join public.entity_types t on t.id = e.entity_type_id
  )
  select jsonb_build_object('n', (select count(*) from hit), 'items', coalesce((
    select jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'slug', slug, 'type', type_key, 'year', year) order by pos)
    from hit where pos <= least(greatest(p_limit, 1), 100)), '[]'::jsonb))
$$;
