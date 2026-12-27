-- A visual list: large photos and a cover, for lists people share (Alex, 27 Dec 2026). It needs a cover, a photo with each thing,
-- 5 to 30 things, one line about it, and the name and photo of its maker. When one of these goes missing it shows as a checklist
-- after a week, until it is there again. Whoever is paid for a list says so on it.

alter table public.lists
  add column cover_id bigint references public.list_photos(id) on delete set null,
  add column paid boolean not null default false,
  add column photos_own_at timestamptz,
  add column short_since timestamptz;
comment on column public.lists.guide is 'A visual list: others see it with large photos and its cover. Only my_visual_list() turns it on.';
comment on column public.lists.cover_id is 'The photo on top of a visual list, and of the picture in chats. Without one the first photo on the list does.';
comment on column public.lists.paid is 'Its maker is paid for it: the list says "Paid partnership".';
comment on column public.lists.photos_own_at is 'When its maker said the photos are their own to share.';
comment on column public.lists.short_since is 'Since when a visual list misses something it needs. After a week it shows as a checklist.';
grant select (cover_id, paid, short_since) on public.lists to anon, authenticated;
create index lists_cover on public.lists (cover_id) where cover_id is not null;
create index lists_visual on public.lists (id) where guide;

/* What a visual list needs, and what this one has. */
create function public.visual_needs(l public.lists) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('cover', l.cover_id is not null, 'line', nullif(trim(l.description), '') is not null, 'things', m.n, 'photos', m.without,
    'name', nullif(trim(f.display_name), '') is not null, 'face', coalesce(f.avatar_url, '') <> '' and f.avatar_url !~* '^https?:',
    'ready', l.cover_id is not null and nullif(trim(l.description), '') is not null and m.n between 5 and 30 and m.without = 0
      and nullif(trim(f.display_name), '') is not null and coalesce(f.avatar_url, '') <> '' and f.avatar_url !~* '^https?:')
  from public.profiles f, (select count(*) as n, count(*) filter (where not exists (select 1 from public.list_photos p where p.list_id = x.list_id and p.entity_id = x.entity_id)) as without
    from public.list_members x where x.list_id = l.id and not x.excluded) m
  where f.id = l.owner_id;
$$;
/* Others see it with large photos now. */
create function public.shows_visual(l public.lists) returns boolean language sql stable set search_path = '' as $$
  select l.guide and (l.short_since is null or l.short_since > now() - interval '7 days');
$$;

alter table public.notices drop constraint notices_kind_check;
alter table public.notices add constraint notices_kind_check check (kind = any (array['approved', 'declined', 'taken_down', 'followers', 'suggested', 'joined', 'invited', 'used', 'not_used', 'given', 'visual']));
create unique index notices_visual_once on public.notices (list_id) where kind = 'visual' and seen_at is null;

/* Keeps since when a visual list misses something, and tells its maker once. */
create function public.check_visual(p_lists bigint[]) returns void language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_ready boolean;
begin
  for l in select * from public.lists where id = any (p_lists) and guide and owner_id is not null order by id for no key update loop
    v_ready := coalesce((public.visual_needs(l) ->> 'ready')::boolean, false);
    if v_ready and l.short_since is not null then
      update public.lists set short_since = null where id = l.id;
      delete from public.notices where list_id = l.id and kind = 'visual' and seen_at is null;
    elsif not v_ready and l.short_since is null then
      update public.lists set short_since = now() where id = l.id;
      insert into public.notices (user_id, list_id, kind) values (l.owner_id, l.id, 'visual') on conflict do nothing;
    end if;
  end loop;
end $$;

create function public.visual_photo_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.check_visual(array[case when tg_op = 'DELETE' then old.list_id else new.list_id end]); return null; end $$;
create trigger list_photos_visual after insert or delete on public.list_photos for each row execute function public.visual_photo_changed();

create function public.visual_members_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare v bigint[];
begin
  -- Only a few lists are visual, so a load of thousands of things asks only this.
  v := array(select l.id from public.lists l where l.guide and exists (select 1 from changed c where c.list_id = l.id));
  if cardinality(v) > 0 then perform public.check_visual(v); end if;
  return null;
end $$;
create trigger list_members_visual_added after insert on public.list_members referencing new table as changed for each statement execute function public.visual_members_changed();
create trigger list_members_visual_removed after delete on public.list_members referencing old table as changed for each statement execute function public.visual_members_changed();
create trigger list_members_visual_updated after update on public.list_members referencing new table as changed for each statement
  when (coalesce(current_setting('pinpoint.copying', true), '') <> 'on') execute function public.visual_members_changed();

create function public.visual_list_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.check_visual(array[new.id]); return null; end $$;
create trigger lists_visual_changed after update of description, cover_id, owner_id on public.lists for each row when (new.guide) execute function public.visual_list_changed();

create function public.visual_maker_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.check_visual(array(select id from public.lists where owner_id = new.id and guide)); return null; end $$;
create trigger profiles_visual after update of display_name, avatar_url on public.profiles for each row execute function public.visual_maker_changed();

/* A new list or a copy has no photos yet, so it can't be visual. Nothing but my_visual_list() turns it on later. */
create function public.visual_starts_off() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.guide := false;
  elsif new.owner_id is not null and coalesce(current_setting('pinpoint.visual', true), '') <> 'on' then new.guide := false; end if;
  if not new.guide then new.short_since := null; end if;
  return new;
end $$;
create trigger lists_visual_starts before insert on public.lists for each row when (new.guide) execute function public.visual_starts_off();
create trigger lists_visual_on before update of guide on public.lists for each row when (new.guide is distinct from old.guide) execute function public.visual_starts_off();

/* How your list stands: whether it is visual, what it needs, its cover, and whether you are paid for it. With p_change it changes that first. */
create function public.my_visual_list(p_id bigint, p_change jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_needs jsonb;
begin
  l := public.own_list(p_id);
  if p_change is not null then
    if exists (select 1 from jsonb_object_keys(p_change) k where k not in ('on', 'cover', 'paid', 'mine')) then raise exception 'Unknown field'; end if;
    if p_change ? 'cover' then
      if not exists (select 1 from public.list_photos where id = (p_change ->> 'cover')::bigint and list_id = p_id) then raise exception 'That photo is not on this list any more'; end if;
      update public.lists set cover_id = (p_change ->> 'cover')::bigint where id = p_id;
      perform public.send_back(array[p_id]);
    end if;
    if p_change ? 'paid' then update public.lists set paid = coalesce((p_change ->> 'paid')::boolean, false) where id = p_id; end if;
    if p_change -> 'mine' = 'true' then update public.lists set photos_own_at = coalesce(photos_own_at, now()) where id = p_id; end if;
    if p_change ? 'on' then
      select * into l from public.lists where id = p_id;
      if p_change -> 'on' = 'true' then
        if not (public.visual_needs(l) ->> 'ready')::boolean then raise exception 'It still misses something'; end if;
        if l.photos_own_at is null then raise exception 'Say first that the photos are yours to share'; end if;
      end if;
      perform set_config('pinpoint.visual', 'on', true);
      update public.lists set guide = p_change -> 'on' = 'true' where id = p_id;
      perform set_config('pinpoint.visual', '', true);
    end if;
    select * into l from public.lists where id = p_id;
  end if;
  v_needs := public.visual_needs(l);
  return jsonb_build_object('on', l.guide, 'shows', public.shows_visual(l), 'until', to_char(l.short_since + interval '7 days', 'YYYY-MM-DD'), 'paid', l.paid, 'mine', l.photos_own_at is not null, 'needs', v_needs,
    'cover', (select jsonb_build_object('id', p.id::text, 'path', p.storage_path, 'name', e.canonical_name) from public.list_photos p join public.entities e on e.id = p.entity_id where p.id = l.cover_id),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id::text, 'path', p.storage_path, 'name', e.canonical_name) order by m.rank nulls last, m.ordinal nulls first, e.canonical_name, p.position, p.id), '[]')
      from public.list_photos p join public.entities e on e.id = p.entity_id join public.list_members m on m.list_id = p.list_id and m.entity_id = p.entity_id where p.list_id = p_id and not m.excluded));
end $$;

/* How others see your list, or would see it as a visual list. */
create function public.my_list_preview(p_id bigint) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.open_page(l) || jsonb_build_object('visual', true) from public.lists l where l.id = p_id and l.owner_id = auth.uid();
$$;

create or replace function public.open_page(l public.lists) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id::text, 'slug', l.slug, 'name', l.name, 'description', l.description, 'category', public.list_category(l.id), 'icon', l.icon, 'hue', l.hue,
    'numbers', l.numbers, 'word', l.tick_word, 'visual', public.shows_visual(l), 'paid', l.paid,
    'cover', (select p.storage_path from public.list_photos p where p.id = l.cover_id),
    'path', '/' || f.username || '/l/' || l.address,
    'by', coalesce(nullif(f.display_name, ''), f.username), 'maker', case when f.profile_public then jsonb_build_object('username', f.username, 'photo', f.avatar_url) end,
    'photos', (select jsonb_object_agg(x.entity_id, x.paths) from (select p.entity_id, jsonb_agg(p.storage_path order by p.position, p.id) as paths from public.list_photos p where p.list_id = l.id group by p.entity_id) x),
    'page', public.my_list_page(l.id, null, 'all', case when exists (select 1 from public.list_members m where m.list_id = l.id and m.rank is not null and not m.excluded) then 'rank' else 'az' end, null, 500, 0),
    'points', public.my_list_points(l.id, null, 4000))
  from public.profiles f where f.id = l.owner_id;
$$;

revoke execute on function public.visual_needs(public.lists), public.shows_visual(public.lists), public.check_visual(bigint[]), public.visual_photo_changed(), public.visual_members_changed(), public.visual_list_changed(),
  public.visual_maker_changed(), public.visual_starts_off() from public, anon, authenticated;
revoke execute on function public.my_visual_list(bigint, jsonb), public.my_list_preview(bigint) from public, anon;
grant execute on function public.my_visual_list(bigint, jsonb), public.my_list_preview(bigint) to authenticated;

-- Lists that had large photos already keep them for a week, and their maker hears what they need now.
select public.check_visual(array(select id from public.lists where guide));
