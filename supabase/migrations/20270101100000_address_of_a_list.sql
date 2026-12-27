-- A list somebody made has an address of its own, /lotte/l/europe-by-camper, and a page for people who come in through a link.
-- Alex, 27 Dec 2026: "custom url, [username]/l/[list name]. where list name is auto generated but can be edited."

alter table public.lists add column address text, add column address_own boolean not null default false;
comment on column public.lists.address is 'Its address after the username of its maker, now. Every one it ever had is in list_addresses.';
comment on column public.lists.address_own is 'Its maker chose the address, so it does not follow the name any more.';
grant select (address) on public.lists to anon, authenticated;

create table public.list_addresses (
  owner_id uuid not null references auth.users(id) on delete cascade,
  address text not null check (address ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(address) <= 40),
  list_id bigint not null references public.lists(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, address)
);
comment on table public.list_addresses is 'Every address a list had, by its maker of that time, so old links keep working.';
create index list_addresses_list on public.list_addresses (list_id);
alter table public.list_addresses enable row level security;
revoke all on public.list_addresses from anon, authenticated;

create table public.old_usernames (
  username text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
comment on table public.old_usernames is 'Names people had before, only to keep links to their lists working. Who has the name now goes first.';
create index old_usernames_user on public.old_usernames (user_id);
alter table public.old_usernames enable row level security;
revoke all on public.old_usernames from anon, authenticated;

create function public.keep_username() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.old_usernames (username, user_id) values (lower(old.username), old.id)
    on conflict (username) do update set user_id = excluded.user_id, created_at = now();
  return null;
end $$;
create trigger profiles_keep_username after update of username on public.profiles for each row
  when (lower(old.username) <> lower(new.username)) execute function public.keep_username();

-- "My 12 favourite cafés in Cape Town" is 12-cafes-cape-town: at most four words and 30 letters.
create function public.short_address(p_name text) returns text language plpgsql immutable set search_path = '' as $$
declare v_all text[] := string_to_array(public.slugify(p_name), '-'); v text[]; w text; v_out text := '';
begin
  v := array(select x from unnest(v_all) with ordinality u(x, i)
    where x <> all (array['my', 'the', 'a', 'an', 'our', 's', 'favourite', 'favorite', 'favourites', 'favorites']) order by i);
  if cardinality(v) = 0 then v := v_all; end if;
  if cardinality(v) > 4 then
    v := array(select x from unnest(v) with ordinality u(x, i) where x <> all (array['in', 'of', 'to', 'for', 'and', 'at', 'on', 'by', 'with', 'from']) order by i);
  end if;
  foreach w in array v[1:4] loop
    exit when v_out <> '' and length(v_out) + 1 + length(w) > 30;
    v_out := case when v_out = '' then left(w, 30) else v_out || '-' || w end;
  end loop;
  return coalesce(nullif(v_out, ''), 'list');
end $$;

-- The first one free with this maker. An address another list of theirs had once stays with that list.
create function public.free_address(p_owner uuid, p_base text, p_list bigint) returns text language plpgsql stable security definer set search_path = '' as $$
declare v text := p_base; n int := 1;
begin
  while exists (select 1 from public.list_addresses where owner_id = p_owner and address = v and list_id is distinct from p_list) loop n := n + 1; v := p_base || '-' || n; end loop;
  return v;
end $$;

create function public.list_gets_address() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_id is null then new.address := null; new.address_own := false; return new; end if;
  if tg_op = 'UPDATE' and new.owner_id is not distinct from old.owner_id and new.address_own and new.address is not null then return new; end if;
  new.address_own := false;
  new.address := public.free_address(new.owner_id, public.short_address(new.name), new.id);
  return new;
end $$;
create trigger lists_get_address before insert or update of name, owner_id on public.lists for each row execute function public.list_gets_address();

create function public.keep_address() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_id is not null and new.address is not null then
    insert into public.list_addresses (owner_id, address, list_id) values (new.owner_id, new.address, new.id) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger lists_keep_address after insert or update of name, owner_id, address on public.lists for each row execute function public.keep_address();

do $$ declare l record; begin
  for l in select id, name, owner_id from public.lists where owner_id is not null order by id loop
    update public.lists set address = public.free_address(l.owner_id, public.short_address(l.name), l.id) where id = l.id;
  end loop;
end $$;

/* What the address would become, whether it is free, and with p_save it is that from now on. An empty one follows the name again. */
create function public.my_list_address(p_id bigint, p_address text, p_save boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.lists; v text; v_free boolean;
begin
  l := public.own_list(p_id);
  v := trim(both '-' from left(public.slugify(p_address), 40));
  if v = '' then v := public.free_address(l.owner_id, public.short_address(l.name), l.id); end if;
  v_free := not exists (select 1 from public.list_addresses where owner_id = l.owner_id and address = v and list_id <> l.id);
  if p_save then
    if not v_free then raise exception 'Another list of yours has or had this address'; end if;
    if v <> l.address and (select count(*) from public.list_addresses where list_id = l.id) >= 50 then raise exception 'You changed this address very often. Keep one of these'; end if;
    update public.lists set address = v, address_own = trim(coalesce(p_address, '')) <> '' where id = l.id;
  end if;
  return jsonb_build_object('address', v, 'free', v_free);
end $$;

-- The page for who comes in through a link ------------------------------------------------
/* A list as somebody new sees it, with the photos of its maker. Whoever calls this checked that they may see it. */
create function public.open_page(l public.lists) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id::text, 'slug', l.slug, 'name', l.name, 'description', l.description, 'category', public.list_category(l.id), 'icon', l.icon, 'hue', l.hue,
    'numbers', l.numbers, 'word', l.tick_word,
    'path', '/' || f.username || '/l/' || l.address,
    'by', coalesce(nullif(f.display_name, ''), f.username), 'maker', case when f.profile_public then jsonb_build_object('username', f.username, 'photo', f.avatar_url) end,
    'photos', (select jsonb_object_agg(x.entity_id, x.paths) from (select p.entity_id, jsonb_agg(p.storage_path order by p.position, p.id) as paths from public.list_photos p where p.list_id = l.id group by p.entity_id) x),
    'page', public.my_list_page(l.id, null, 'all', case when exists (select 1 from public.list_members m where m.list_id = l.id and m.rank is not null and not m.excluded) then 'rank' else 'az' end, null, 500, 0),
    'points', public.my_list_points(l.id, null, 4000))
  from public.profiles f where f.id = l.owner_id;
$$;

CREATE OR REPLACE FUNCTION public.shared_list(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.open_page(l) || jsonb_build_object('mine', l.owner_id is not distinct from auth.uid(),
    'joined', exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = auth.uid()))
  from public.list_links k join public.lists l on l.id = k.list_id
  where k.code = p_code and l.owner_id is not null and l.taken_down_at is null;
$function$;

/* A public list somebody made, for who has no account. Null for every other list, and for one too long to tick on one page. */
create function public.open_list(p_slug text) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.open_page(l) from public.lists l
  where l.slug = p_slug and l.owner_id is not null and l.visibility = 'public' and l.taken_down_at is null
    and coalesce((select z.members from public.list_sizes z where z.list_id = l.id), 0) between 1 and 500;
$$;

/* The list at /username/l/address, also when it or its maker was called otherwise. Only when you may see it. */
create function public.list_at(p_username text, p_address text) returns text language sql stable security definer set search_path = '' as $$
  select l.slug
  from (select id, 1 as o from public.profiles where lower(username) = lower(p_username)
    union all select user_id, 2 from public.old_usernames where username = lower(p_username)) who
  join public.list_addresses a on a.owner_id = who.id and a.address = lower(p_address)
  join public.lists l on l.id = a.list_id
  where l.visibility = 'public' or l.owner_id = auth.uid() or public.i_joined(l.id)
  order by who.o limit 1;
$$;

revoke execute on function public.keep_username(), public.short_address(text), public.free_address(uuid, text, bigint), public.list_gets_address(), public.keep_address(), public.open_page(public.lists) from public, anon, authenticated;
revoke execute on function public.my_list_address(bigint, text, boolean), public.open_list(text), public.list_at(text, text) from public, anon;
grant execute on function public.my_list_address(bigint, text, boolean) to authenticated;
grant execute on function public.open_list(text), public.list_at(text, text) to anon, authenticated;
