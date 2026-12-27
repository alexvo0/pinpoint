-- Looking after a list (step 3 of making lists; design approved by Alex, 26 Dec 2026): what closed, what is on it twice and what
-- is new on the list it was copied from; giving a list to somebody who helps; a reason when a list isn't approved; and the new
-- things we doubt apart from the list they came with.

alter table public.notices add column reason text;
alter table public.notices drop constraint notices_kind_check;
alter table public.notices add constraint notices_kind_check
  check (kind in ('approved', 'declined', 'taken_down', 'followers', 'suggested', 'joined', 'invited', 'used', 'not_used', 'given'));

-- What the maker looked at and wants to keep as it is: something closed, or two things that look alike.
create table public.list_looked (
  list_id bigint not null references public.lists on delete cascade,
  kind text not null check (kind in ('closed', 'twice')),
  entity_id bigint not null references public.entities on delete cascade,
  other_id bigint not null default 0,
  primary key (list_id, kind, entity_id, other_id)
);
create index list_looked_entity on public.list_looked (entity_id);
-- What stood on the list a copy was made from: what is not in here is new there.
create table public.list_copies (
  list_id bigint primary key references public.lists on delete cascade,
  known bigint[] not null
);
insert into public.list_copies (list_id, known)
  select l.id, array_agg(m.entity_id) from public.lists l join public.list_members m on m.list_id = l.copied_from and not m.excluded
  where l.copied_from is not null and l.owner_id is not null group by l.id;
-- New things of people that we don't check: they stay on their list, but out of search.
create table public.things_left (
  entity_id bigint primary key references public.entities on delete cascade,
  at timestamptz not null default now()
);
-- A photo that somebody else put on a list which is yours now, and which you took off: its file is still in their folder.
create table public.list_photos_loose (
  storage_path text primary key,
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null default now()
);
create index list_photos_loose_user on public.list_photos_loose (user_id);
alter table public.list_looked enable row level security;
alter table public.list_copies enable row level security;
alter table public.things_left enable row level security;
alter table public.list_photos_loose enable row level security;
revoke all on public.list_looked, public.list_copies, public.things_left, public.list_photos_loose from anon, authenticated;
grant select on public.list_photos_loose to authenticated;
create policy "own loose photos" on public.list_photos_loose for select to authenticated using (user_id = (select auth.uid()));
create policy "list photos see loose" on storage.objects for select to authenticated
  using (bucket_id = 'list-photos' and name in (select storage_path from public.list_photos_loose where user_id = (select auth.uid())));
create policy "list photos delete loose" on storage.objects for delete to authenticated
  using (bucket_id = 'list-photos' and name in (select storage_path from public.list_photos_loose where user_id = (select auth.uid())));

create function public.list_photo_loose() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or v_me = old.user_id or not exists (select 1 from auth.users where id = v_me) then return old; end if;
  delete from public.list_photos_loose where user_id = v_me and at < now() - interval '1 day';
  insert into public.list_photos_loose (storage_path, user_id)
    values (old.storage_path, v_me), (regexp_replace(old.storage_path, '/([0-9a-f-]{36})\.', '/small-\1.'), v_me) on conflict do nothing;
  return old;
end $$;
create trigger list_photo_loose after delete on public.list_photos for each row execute function public.list_photo_loose();

-- Why we doubt a new thing: a place without a spot on the map, or one that looks like something we have. Null when we don't.
create function public.thing_doubts(p_entity bigint) returns jsonb language sql stable security definer set search_path = '' as $$
  with me as materialized (select e.id, e.geog, e.name_key, e.entity_type_id, e.year_num, t.primitive from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.id = p_entity),
  same as (
    select o.id from me join public.entities o on o.name_key = me.name_key and o.entity_type_id = me.entity_type_id and o.id <> me.id and o.status = 'active'
      and (o.geog is null or me.geog is null or extensions.st_dwithin(o.geog, me.geog, 10000)) and (o.year_num is null or me.year_num is null or o.year_num = me.year_num)
    union
    select n.id from me cross join lateral (select o.id, o.name_key from public.entities o
      where me.geog is not null and extensions.st_dwithin(o.geog, me.geog, 2000) and o.entity_type_id = me.entity_type_id and o.id <> me.id and o.status = 'active' offset 0) n
      where extensions.similarity(n.name_key, me.name_key) > 0.5
  ), alike as (
    select coalesce(jsonb_agg(jsonb_build_object('id', o.id::text, 'name', o.canonical_name, 'type', t.key, 'place', coalesce(nullif(o.attributes ->> 'city', ''), nullif(o.attributes ->> 'address', ''))) order by o.id), '[]') as v
    from (select id from same order by id limit 3) s join public.entities o on o.id = s.id join public.entity_types t on t.id = o.entity_type_id
  )
  select case when me.primitive = 'place' and me.geog is null or alike.v <> '[]' then jsonb_build_object('no_place', me.primitive = 'place' and me.geog is null, 'same', alike.v) end from me, alike;
$$;

CREATE OR REPLACE FUNCTION public.my_copy_list(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me uuid := auth.uid(); s public.lists; l public.lists; v_cat int; v_name text;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into s from public.lists x where x.id = p_id and (x.visibility <> 'private' or x.owner_id = v_me or x.left_at is not null and public.i_follow(x.id) or x.owner_id is not null and x.taken_down_at is null and public.i_joined(x.id));
  if s.id is null then raise exception 'That list does not exist'; end if;
  if (select count(*) from public.list_members where list_id = p_id and not excluded) > 5000 then raise exception 'This list is too long to make your own'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own list' || v_me::text, 0));
  if (select count(*) from public.lists where owner_id = v_me) >= 200 then raise exception 'You can make up to 200 lists'; end if;
  -- Two lists of one name can't be told apart on Home.
  v_name := left(case when s.name ~* '^my ' then s.name || ' (copy)' else 'My ' || s.name end, 120);
  insert into public.catalogues (key, name, entity_type_id, size_class)
    select 'made_' || replace(gen_random_uuid()::text, '-', ''), 'Made in the app', entity_type_id, 'finite' from public.catalogues where id = s.catalogue_id returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, kind, visibility, owner_id, default_order, icon, hue, category_id, tick_word, copied_from, guide, numbers)
    values (v_cat, v_name, public.free_slug(v_name, null), 'manual', 'private', v_me, s.default_order, s.icon, s.hue, s.category_id, s.tick_word, s.id, s.guide, s.numbers) returning * into l;
  insert into public.list_members (list_id, entity_id, ordinal, rank, pinned)
    select l.id, entity_id, ordinal, rank, true from public.list_members where list_id = p_id and not excluded;
  insert into public.list_copies (list_id, known) select l.id, array_agg(entity_id) from public.list_members where list_id = p_id and not excluded having count(*) > 0;
  perform public.write_list_details(l.id, public.list_own_details(p_id));
  if public.list_category(p_id) = 'other' then
    insert into public.list_themes (list_id, theme_id) select l.id, theme_id from public.list_themes where list_id = p_id;
  end if;
  insert into public.list_follows (user_id, list_id, position)
    select v_me, l.id, coalesce(max(position), -1) + 1 from public.list_follows where user_id = v_me;
  perform public.refresh_list(l.id);
  return jsonb_build_object('id', l.id::text, 'slug', l.slug);
end $function$;

CREATE OR REPLACE FUNCTION public.my_own_list(p_id bigint, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (
    select l.id, case when l.owner_id = auth.uid() then 'maker' else 'adder' end as role
    from public.lists l where l.id = p_id and (l.owner_id = auth.uid() or l.owner_id is not null and l.taken_down_at is null
      and exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = auth.uid() and p.can_add))
  ), m as (
    select lm.rank, lm.ordinal, lm.note, lm.which, e.id, e.canonical_name, e.name_key, e.attributes ->> 'kind' as what, e.created_by, t.key as type_key, a.user_id as added_by
    from me join public.list_members lm on lm.list_id = me.id and not lm.excluded
    join public.entities e on e.id = lm.entity_id join public.entity_types t on t.id = e.entity_type_id
    left join public.list_added a on a.list_id = lm.list_id and a.entity_id = lm.entity_id
  ), hit as (
    select * from m where nullif(trim(p_q), '') is null or strpos(name_key, public.f_unaccent(trim(p_q))) > 0
  ), page as (
    select *, row_number() over (order by rank nulls last, ordinal nulls first, canonical_name, id) as o from hit
    order by o limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('id', l.id::text, 'role', me.role, 'name', l.name, 'slug', l.slug, 'description', l.description, 'default_order', l.default_order,
    'category', public.list_category(l.id), 'under', (select g.key from public.entity_types g where g.id = l.category_id), 'themes', public.list_own_themes(l.id), 'details', public.list_own_details(l.id),
    'public', l.visibility <> 'private', 'friends', l.for_friends, 'by', (select coalesce(nullif(f.display_name, ''), f.username, 'Somebody') from public.profiles f where f.id = l.owner_id),
    'ideas', case when me.role = 'maker' then (select count(*) from public.list_ideas i where i.list_id = l.id and i.status = 'open') + (select count(*) from public.suggestions s where s.list_id = l.id and s.status = 'open' and s.kind <> 'report') else 0 end, 'icon', l.icon, 'hue', l.hue, 'show_total', l.show_total, 'tick_word', l.tick_word, 'taken_down', l.taken_down_at is not null, 'review', l.review_state, 'reason', case when me.role = 'maker' and l.review_state = 'declined' then (select t.reason from public.notices t where t.list_id = l.id and t.kind = 'declined' order by t.id desc limit 1) end, 'check_at', public.followers_for_check(),
    'followers', (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id <> l.owner_id),
    'ranked', exists (select 1 from m where rank is not null), 'numbers', l.numbers, 'guide', l.guide, 'things', (select count(*) from m), 'found', (select count(*) from hit),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'type', type_key, 'kind', what, 'rank', rank, 'note', note, 'which', coalesce(which, false),
        'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id::text, 'path', h.storage_path) order by h.position, h.id), '[]') from public.list_photos h where h.list_id = me.id and h.entity_id = page.id), 'moments', public.my_moments(id, type_key),
        'mine', created_by is not null and public.is_my_thing(id), 'off', true,
        'by', case when added_by <> auth.uid() then (select coalesce(nullif(f.display_name, ''), f.username, 'Somebody') from public.profiles f where f.id = added_by) end,
        'countries', case when created_by = auth.uid() then public.entity_country_codes(id) end) order by o), '[]') from page))
  from me join public.lists l on l.id = me.id;
$function$;

drop function public.admin_review_list(bigint, boolean);
CREATE OR REPLACE FUNCTION public.admin_review_list(p_id bigint, p_approve boolean, p_reason text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.lists; v_ids bigint[];
begin
  perform public.require_admin();
  select * into l from public.lists where id = p_id for update;
  if l.id is null then raise exception 'That list does not exist'; end if;
  if l.owner_id is null and l.maker_org_id is null and not (p_approve and l.review_state = 'unchecked') then raise exception 'Pinpoint''s own lists need no approval'; end if;
  if l.owner_id is not null and l.visibility = 'private' then raise exception 'Its maker took this list back'; end if;
  update public.lists set review_state = case when l.review_state = 'unchecked' then 'none' when p_approve then 'approved' else 'declined' end, reviewed_at = now(), reviewed_by = auth.uid()
  where id = p_id;
  if p_approve then
    with u as (update public.entities e set status = 'active' from public.list_members m
      where m.list_id = p_id and not m.excluded and m.entity_id = e.id and e.status = 'unchecked' and public.thing_doubts(e.id) is null returning e.id)
    select array_agg(id) into v_ids from u;
  end if;
  insert into public.notices (user_id, list_id, kind, reason)
    select l.owner_id, p_id, case when p_approve then 'approved' else 'declined' end, case when not p_approve then left(nullif(trim(p_reason), ''), 500) end where l.owner_id is not null;
  return public.note_edit(case when p_approve then 'approve' else 'decline' end, null, p_id, l.name, case when not p_approve then left(nullif(trim(p_reason), ''), 500) end,
    jsonb_build_object('review_state', l.review_state, 'reviewed_at', l.reviewed_at, 'reviewed_by', l.reviewed_by, 'checked', to_jsonb(coalesce(v_ids, '{}'))));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'suggestions', (select coalesce(jsonb_agg(x order by x ->> 'at'), '[]') from (
      select jsonb_build_object('id', s.id::text, 'kind', s.kind, 'field', s.field, 'value', s.value, 'note', s.note, 'at', s.created_at, 'who', p.username,
        'entity', case when e.id is not null then jsonb_build_object('id', e.id::text, 'name', e.canonical_name, 'type', et.key,
          'fields', public.entity_fields(e.id), 'countries', public.thing_countries(e.id),
          'parts', exists (select 1 from public.containment_edges ce where ce.parent_id = e.id and ce.kind = 'component'), 'logs', (select count(distinct user_id) from public.logs where entity_id = e.id),
          'lists', (select coalesce(jsonb_agg(ml.name order by ml.name), '[]') from public.list_members mm join public.lists ml on ml.id = mm.list_id and (ml.owner_id is null or ml.visibility <> 'private' or ml.owner_id = auth.uid()) where mm.entity_id = e.id and not mm.excluded)) end,
        'list', case when l.id is not null then jsonb_build_object('id', l.id::text, 'name', l.name, 'description', l.description, 'type', lt.key) end) as x
      from (select o.*, row_number() over (partition by o.entity_id is null, o.kind, case when o.field like 'a.%' then null else o.field end order by o.created_at, o.id) as n
        from public.suggestions o where o.status = 'open' and o.kind <> 'double') s
      left join public.profiles p on p.id = s.user_id
      left join public.entities e on e.id = s.entity_id left join public.entity_types et on et.id = e.entity_type_id
      left join public.lists l on l.id = s.list_id left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types lt on lt.id = c.entity_type_id
      where s.n <= 100) q),
    'things', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id::text, 'name', x.name, 'type', x.type, 'who', x.username, 'at', x.created_at, 'list', x.list, 'list_id', x.list_id::text, 'doubts', x.doubts) order by x.created_at, x.id), '[]')
      from (select distinct on (e.id) e.id, e.canonical_name as name, t.key as type, p.username, e.created_at, l.name as list, l.id as list_id, public.thing_doubts(e.id) as doubts
        from public.lists l join public.list_members m on m.list_id = l.id and not m.excluded join public.entities e on e.id = m.entity_id and e.status = 'unchecked'
        join public.entity_types t on t.id = e.entity_type_id left join public.profiles p on p.id = e.created_by
        where l.review_state = 'approved' and l.visibility = 'public' and l.owner_id is not null and not exists (select 1 from public.things_left x where x.entity_id = e.id)
        order by e.id, l.id limit 100) x),
    'counts', (select coalesce(jsonb_agg(jsonb_build_object('thing', c.thing, 'kind', c.kind, 'field', c.field, 'n', c.n)), '[]')
      from (select entity_id is not null as thing, kind, case when field like 'a.%' then null else field end as field, count(*) as n
        from public.suggestions where status = 'open' and kind <> 'double' group by 1, 2, 3) c),
    'lists', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'description', l.description, 'type', t.key, 'who', p.username, 'again', l.reviewed_at is not null, 'followers', (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id is distinct from l.owner_id),
        'things', (select count(*) from public.list_members m where m.list_id = l.id and not m.excluded)) order by (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id is distinct from l.owner_id) desc, l.id), '[]')
      from public.lists l left join public.profiles p on p.id = l.owner_id
      left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types t on t.id = c.entity_type_id
      where l.review_state = 'waiting' and l.visibility = 'public'));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_list_changes(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.require_admin();
  return (
    with l as (select * from public.lists where id = p_id and visibility <> 'private'),
    ed as (select h.* from public.catalogue_edits h join l on h.list_id = l.id and (h.actor = l.owner_id or h.actor in (select p.user_id from public.list_people p where p.list_id = l.id)
             or exists (select 1 from public.profiles w where w.id = h.actor and w.role is distinct from 'admin'))
           where h.created_at > l.reviewed_at and h.undone_at is null),
    moves as (
      select distinct on (x.entity) x.entity, x.action from (
        select ed.id, ed.action, a::bigint as entity from ed cross join lateral jsonb_array_elements_text(ed.before -> 'added') a where ed.action = 'list_add'
        union all select id, action, entity_id from ed where action = 'list_remove') x order by x.entity, x.id),
    net as (
      select e.canonical_name as name, v.action, exists (select 1 from public.list_members m where m.list_id = p_id and m.entity_id = v.entity and not m.excluded) as here
      from moves v join public.entities e on e.id = v.entity),
    now_ as (select to_jsonb(l) || jsonb_build_object('category', public.list_category(l.id), 'themes', public.list_own_themes(l.id), 'details', public.list_own_details(l.id)) as v from l),
    fields as (
      select distinct on (f.key) f.key, f.value as was, coalesce(now_.v -> f.key, 'null') as is_now
      from ed cross join now_ cross join lateral jsonb_each(ed.before -> 'fields') f where ed.action = 'edit_list' order by f.key, ed.id)
    select jsonb_build_object(
      'added', (select coalesce(jsonb_agg(name order by name), '[]') from net where action = 'list_add' and here),
      'removed', (select coalesce(jsonb_agg(name order by name), '[]') from net where action = 'list_remove' and not here),
      'fields', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'was', was, 'now', is_now) order by key), '[]') from fields where was <> is_now),
      'notes', (select coalesce(jsonb_agg(jsonb_build_object('name', e.canonical_name, 'note', m.note) order by e.canonical_name), '[]')
        from l join public.list_members m on m.list_id = l.id and not m.excluded join public.entities e on e.id = m.entity_id
        where l.reviewed_at is null and m.note is not null or m.entity_id in (select entity_id from ed where action = 'list_note')),
      'reordered', exists (select 1 from ed where action = 'list_order'),
      'new', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id::text, 'name', e.canonical_name, 'type', (select t.key from public.entity_types t where t.id = e.entity_type_id),
          'doubts', public.thing_doubts(e.id)) order by e.canonical_name), '[]')
        from l join public.list_members m on m.list_id = l.id and not m.excluded join public.entities e on e.id = m.entity_id and e.status = 'unchecked'
          and not exists (select 1 from public.things_left x where x.entity_id = e.id))));
end $function$;

/* One thing as the pop-up shows it. */
create function public.look_thing(p_id bigint) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id::text, 'name', e.canonical_name, 'type', t.key, 'kind', e.attributes ->> 'kind',
    'place', coalesce(nullif(e.attributes ->> 'city', ''), nullif(e.attributes ->> 'address', '')), 'year', e.year_num)
  from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.id = p_id;
$$;

/* What needs a look on your own list. Empty ({}) when nothing does, or when it is somebody else's. */
create function public.my_list_look(p_id bigint) returns jsonb language sql stable security definer set search_path = '' as $$
  with l as materialized (select * from public.lists where id = p_id and owner_id = auth.uid()),
  m as materialized (select x.entity_id, x.sort_key, x.year_num, x.lat, x.lng from l join public.list_members x on x.list_id = l.id and not x.excluded),
  shut as (
    select jsonb_agg(jsonb_build_object('id', q.id::text, 'name', q.canonical_name, 'type', q.key, 'closed', q.closed, 'reopens', q.reopens) order by q.canonical_name, q.id) as v
    from (select e.id, e.canonical_name, t.key, e.attributes ->> 'closed' as closed, e.attributes ->> 'reopens' as reopens
      from m join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id
      where e.attributes ? 'closed' and public.is_closed(e.attributes) and not exists (select 1 from public.list_looked k where k.list_id = p_id and k.kind = 'closed' and k.entity_id = e.id)
      order by e.canonical_name, e.id limit 100) q
  ), pairs as (
    select least(a.entity_id, b.entity_id) as a, greatest(a.entity_id, b.entity_id) as b from m a join m b on b.sort_key = a.sort_key and b.entity_id > a.entity_id
      where (a.year_num is null or b.year_num is null or a.year_num = b.year_num)
        and (a.lat is null or b.lat is null or abs(a.lat - b.lat) < 0.005 and abs(a.lng - b.lng) < 0.01)
  ), twice as (
    select jsonb_agg(jsonb_build_array(public.look_thing(q.a), public.look_thing(q.b)) order by q.a, q.b) as v
    from (select p.a, p.b from pairs p join public.entities a on a.id = p.a join public.entities b on b.id = p.b
      where a.entity_type_id = b.entity_type_id
        and not exists (select 1 from public.list_looked k where k.list_id = p_id and k.kind = 'twice' and k.entity_id = p.a and k.other_id = p.b)
        and not exists (select 1 from public.double_pairs d where d.state = 'kept' and (d.a_id, d.b_id) in ((p.a, p.b), (p.b, p.a)))
      order by p.a, p.b limit 50) q
  ), src as materialized (
    select s.id, s.name, s.slug, c.known from l join public.list_copies c on c.list_id = l.id join public.lists s on s.id = l.copied_from
    where s.visibility <> 'private' or s.owner_id = auth.uid() or s.owner_id is not null and s.taken_down_at is null and public.i_joined(s.id)
  ), fresh as (
    select jsonb_agg(public.look_thing(q.entity_id) order by q.rank nulls last, q.sort_key, q.entity_id) as v
    from (select x.entity_id, x.rank, x.sort_key from src join public.list_members x on x.list_id = src.id and not x.excluded join public.entities e on e.id = x.entity_id
      where x.entity_id <> all (src.known) and x.entity_id not in (select entity_id from m) and e.status in ('active', 'unchecked')
      order by x.rank nulls last, x.sort_key, x.entity_id limit 100) q
  )
  select jsonb_strip_nulls(jsonb_build_object('closed', shut.v, 'twice', twice.v, 'new', fresh.v,
      'from', case when fresh.v is not null then (select jsonb_build_object('name', name, 'slug', slug) from src) end)) from shut, twice, fresh;
$$;
/* Leave it as it is: these stay although they closed, this pair is two things, or these new ones are not for this list. */
create function public.my_looked(p_list bigint, p_kind text, p_ids bigint[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.own_list(p_list);
  if p_ids is null or cardinality(p_ids) not between 1 and 200 then raise exception 'Nothing to change'; end if;
  if p_kind = 'new' then
    update public.list_copies set known = array(select distinct x from unnest(known || p_ids) x) where list_id = p_list;
  elsif p_kind = 'twice' then
    if cardinality(p_ids) <> 2 then raise exception 'Nothing to change'; end if;
    insert into public.list_looked (list_id, kind, entity_id, other_id) select p_list, 'twice', least(p_ids[1], p_ids[2]), greatest(p_ids[1], p_ids[2])
      where (select count(*) from public.list_members m where m.list_id = p_list and m.entity_id = any (p_ids)) = 2 on conflict do nothing;
  elsif p_kind = 'closed' then
    insert into public.list_looked (list_id, kind, entity_id) select p_list, 'closed', m.entity_id from public.list_members m where m.list_id = p_list and m.entity_id = any (p_ids) on conflict do nothing;
  else raise exception 'Nothing to change';
  end if;
end $$;

/* Your own lists with something to look at or to answer, for the mark on your profile. */
create function public.my_lists_to_look() returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(l.id::text), '{}') from public.lists l
  where l.owner_id = auth.uid() and l.taken_down_at is null and (
    exists (select 1 from public.list_ideas i where i.list_id = l.id and i.status = 'open')
    or exists (select 1 from public.suggestions s where s.list_id = l.id and s.status = 'open' and s.kind <> 'report')
    or public.my_list_look(l.id) <> '{}');
$$;

/* Somebody who helps becomes the maker and you leave. Its things, tips, photos, link and followers stay. */
create function public.my_give_list(p_list bigint, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  l := public.own_list(p_list);
  if l.taken_down_at is not null then raise exception 'This list is out of sight, so it can''t go to somebody else'; end if;
  if not exists (select 1 from public.list_people where list_id = p_list and user_id = p_user) then raise exception 'They don''t help with this list any more'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own list' || p_user::text, 0));
  if (select count(*) from public.lists where owner_id = p_user) >= 200 then raise exception 'They have as many lists as somebody can have'; end if;
  update public.lists set owner_id = p_user where id = p_list returning * into l;
  delete from public.list_people where list_id = p_list and user_id = p_user;
  delete from public.list_ideas where list_id = p_list and user_id = p_user and status = 'open';
  delete from public.list_changes where list_id = p_list and user_id = p_user;
  delete from public.list_follows where list_id = p_list and user_id = auth.uid();
  insert into public.list_follows (user_id, list_id, position)
    select p_user, p_list, coalesce(max(position), -1) + 1 from public.list_follows where user_id = p_user on conflict do nothing;
  -- For friends: those of the new maker. Who can't see it any more keeps a copy.
  if l.visibility = 'private' then perform public.leave_behind(l, l.for_friends); end if;
  delete from public.notices where list_id = p_list and user_id = auth.uid();
  insert into public.notices (user_id, list_id, kind) values (p_user, p_list, 'given');
  perform public.refresh_list(p_list);
end $$;

/* A new thing we doubted: it is fine, or it stays on its list and out of search. */
create function public.admin_settle_thing(p_id bigint, p_ok boolean) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform public.require_admin();
  select canonical_name into v_name from public.entities where id = p_id and status = 'unchecked' for update;
  if v_name is null then raise exception 'Someone decided on this one already'; end if;
  if not p_ok then
    insert into public.things_left (entity_id) values (p_id) on conflict do nothing;
    return null;
  end if;
  update public.entities set status = 'active' where id = p_id;
  return public.note_edit('approve', p_id, null, v_name, null, jsonb_build_object('checked', jsonb_build_array(p_id)));
end $$;

revoke execute on function public.list_photo_loose(), public.thing_doubts(bigint), public.look_thing(bigint) from public, anon, authenticated;
revoke execute on function public.my_list_look(bigint), public.my_looked(bigint, text, bigint[]), public.my_lists_to_look(), public.my_give_list(bigint, uuid),
  public.admin_settle_thing(bigint, boolean), public.admin_review_list(bigint, boolean, text) from public, anon;
grant execute on function public.my_list_look(bigint), public.my_looked(bigint, text, bigint[]), public.my_lists_to_look(), public.my_give_list(bigint, uuid),
  public.admin_settle_thing(bigint, boolean), public.admin_review_list(bigint, boolean, text) to authenticated;
