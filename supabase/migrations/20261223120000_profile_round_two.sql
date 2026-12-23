set local lock_timeout = '8s';
-- The second round of the profile (Alex, 23 Dec 2026): a badge offered when you finish a list, your own photo in the
-- round, and a country to pick in For later.

-- A finished list offers its badge once. Closing the message (or pinning) sets this, and it never comes back.
alter table public.user_list_settings add column if not exists badge_asked boolean not null default false;
comment on column public.user_list_settings.badge_asked is 'The message "Put the badge on your profile?" was closed for this list.';

-- Profile photos: public, because everybody who may open the profile sees them. profiles.avatar_url holds the path in
-- this bucket. Anything else in it (such as the address of a Google photo) is not shown.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg'])
on conflict (id) do nothing;
create policy "avatars upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars see own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- My logs, now also by country. "countries" counts what is kept for later, before any filter; the diary leaves it empty.
drop function public.my_logs_page(text, text, text, int, int);
create function public.my_logs_page(
  p_status text default 'logged', p_category text default null, p_q text default null,
  p_limit int default 100, p_offset int default 0, p_country text default null)
returns jsonb
language sql stable set search_path = '' as $$
  with qs as (select nullif(public.f_unaccent(trim(coalesce(p_q, ''))), '') as q),
  own as (
    select l.id, coalesce(m.surviving_id, l.entity_id) as entity_id, l.status, l.rating, l.created_at,
           l.visibility = 'private' as private, l.occurred_precision as prec,
           case when l.occurred_precision <> 'unknown' then l.occurred_on end as day
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = (select auth.uid())
  ),
  base as (
    select o.*, e.canonical_name as name, e.slug, e.name_key, t.key as type_key, coalesce(up.key, t.key) as category,
           nullif(e.attributes->>'address', '') as street, nullif(e.attributes->>'city', '') as city_attr
    from own o
    join public.entities e on e.id = o.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join public.entity_types up on up.id = t.shown_under_id
    where o.status::text = p_status
      -- Something you did is no longer for later, also when only a tick was added.
      and (p_status = 'logged' or not exists (select 1 from own d where d.entity_id = o.entity_id and d.status = 'logged'))
  ),
  -- A country you still want to visit is in itself. World Heritage Sites with parts are where their parts are.
  lands as (
    select distinct b.entity_id, c.natural_key as code, c.canonical_name as name
    from (select distinct entity_id from base) b
    join public.containment_closure g on g.kind = 'geographic' and (g.descendant_id = b.entity_id or g.descendant_id in (
      select p.descendant_id from public.containment_closure p where p.ancestor_id = b.entity_id and p.kind = 'component' and p.depth > 0))
    join public.entities c on c.id = g.ancestor_id
    join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
    where p_status <> 'logged' or p_country is not null
  ),
  hit as (
    select b.* from base b, qs
    where (p_category is null or b.category = p_category)
      and (p_country is null or exists (select 1 from lands w where w.entity_id = b.entity_id and w.code = p_country))
      and (qs.q is null or strpos(b.name_key, qs.q) > 0
           or strpos(public.f_unaccent(coalesce(b.street, '') || ' ' || coalesce(b.city_attr, '')), qs.q) > 0)
  ),
  page as (
    select * from hit order by day desc nulls last, created_at desc, id desc
    limit least(greatest(p_limit, 0), 1000) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'things', (select count(distinct entity_id) from base),
    'matched', (select count(*) from hit),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('key', category, 'n', n) order by n desc, category)
      from (select category, count(distinct entity_id) as n from base group by category) c), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'n', n) order by n desc, name)
      from (select code, name, count(*) as n from lands group by code, name) c), '[]'::jsonb),
    'years', coalesce((select jsonb_agg(jsonb_build_object('year', y, 'n', n) order by y desc nulls last)
      from (select extract(year from day)::int as y, count(*) as n from hit group by 1) g), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id::text, 'entity', entity_id::text, 'name', name, 'slug', slug, 'type', type_key, 'street', street,
        'day', day, 'prec', prec, 'rating', rating, 'private', private,
        'place', coalesce(
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
           where cc.descendant_id = page.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1),
          city_attr,
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
           where cc.descendant_id = page.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1))
      ) order by day desc nulls last, created_at desc, id desc) from page), '[]'::jsonb))
$$;
revoke execute on function public.my_logs_page(text, text, text, int, int, text) from public, anon;
grant execute on function public.my_logs_page(text, text, text, int, int, text) to authenticated;
