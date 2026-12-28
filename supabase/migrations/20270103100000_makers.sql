-- For whoever makes lists for others (Alex, 27 Dec 2026): a profile that opens with their covers, how each list is doing, and
-- the first steps on Home for people who came in through a list.

-- The profile of a maker -------------------------------------------------------------------
alter table public.profiles
  add column creator boolean not null default false,
  add column instagram text check (instagram ~ '^[a-z0-9._]{1,30}$'),
  add column website text check (website ~ '^https://[^\s/]+\.[^\s]+$' and length(website) <= 200);
comment on column public.profiles.creator is 'Others see their profile as a maker: large covers of their visual lists. Written by my_maker_profile() only.';

/* A public list of theirs that shows its large photos now. */
create function public.maker_lists(p_user uuid) returns setof public.lists language sql stable security definer set search_path = '' as $$
  select l.* from public.lists l where l.owner_id = p_user and l.visibility = 'public' and l.taken_down_at is null
    and coalesce((select z.members from public.list_sizes z where z.list_id = l.id), 0) > 0;
$$;

/* What the profile of a maker needs and has. With p_change it changes that first: on, instagram, website. */
create function public.my_maker_profile(p_change jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.profiles; v_lists int; v_insta text; v_site text;
begin
  select * into f from public.profiles where id = auth.uid();
  if f.id is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_change is not null then
    if exists (select 1 from jsonb_object_keys(p_change) k where k not in ('on', 'instagram', 'website')) then raise exception 'Unknown field'; end if;
    if p_change ? 'instagram' then
      -- "@lotte", or the whole address of their page.
      v_insta := nullif(regexp_replace(lower(trim(p_change ->> 'instagram')), '^(https?://)?(www\.)?(instagram\.com/)?@?|[/?].*$', '', 'g'), '');
      if v_insta !~ '^[a-z0-9._]{1,30}$' then raise exception 'That is not the name of an Instagram account'; end if;
      update public.profiles set instagram = v_insta where id = f.id;
    end if;
    if p_change ? 'website' then
      v_site := nullif(trim(p_change ->> 'website'), '');
      v_site := 'https://' || regexp_replace(v_site, '^https?://', '', 'i');
      if length(v_site) > 200 or v_site !~ '^https://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}([/?#][^\s]*)?$' then raise exception 'That is not the address of a website'; end if;
      update public.profiles set website = v_site where id = f.id;
    end if;
  end if;
  select count(*) into v_lists from public.maker_lists(f.id) l where public.shows_visual(l);
  if p_change ? 'on' then
    if p_change -> 'on' = 'true' and (v_lists < 2 or coalesce(f.avatar_url, '') = '' or f.avatar_url ~* '^https?:' or nullif(trim(f.bio), '') is null or not f.profile_public) then raise exception 'It still misses something'; end if;
    update public.profiles set creator = p_change -> 'on' = 'true' where id = f.id;
  end if;
  select * into f from public.profiles where id = f.id;
  return jsonb_build_object('on', f.creator, 'username', f.username, 'instagram', f.instagram, 'website', f.website, 'face', coalesce(f.avatar_url, '') <> '' and f.avatar_url !~* '^https?:',
    'bio', nullif(trim(f.bio), '') is not null, 'lists', v_lists, 'public', f.profile_public);
end $$;

/* The profile of a maker for others: their covers, then their other public lists. Null when they didn't turn it on or it misses something now.
   Never what they ticked or follow. */
create function public.maker_page(p_username text) returns jsonb language sql stable security definer set search_path = '' as $$
  with f as (select * from public.profiles where lower(username) = lower(p_username) and creator and profile_public and coalesce(avatar_url, '') <> '' and nullif(trim(bio), '') is not null),
  l as materialized (select x.*, public.shows_visual(x.*::public.lists) as large, coalesce((select z.members from public.list_sizes z where z.list_id = x.id), 0) as things from f cross join lateral public.maker_lists(f.id) x)
  select jsonb_build_object('username', f.username, 'name', coalesce(nullif(f.display_name, ''), f.username), 'bio', f.bio, 'avatar', f.avatar_url, 'instagram', f.instagram, 'website', f.website,
    'lists', (select jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'path', '/' || f.username || '/l/' || l.address, 'category', public.list_category(l.id), 'icon', l.icon, 'hue', l.hue, 'things', l.things, 'paid', l.paid,
        'cover', case when l.large then coalesce((select p.storage_path from public.list_photos p where p.id = l.cover_id), (select p.storage_path from public.list_photos p where p.list_id = l.id order by p.id limit 1)) end)
      order by l.large desc, (select count(*) from public.list_follows w where w.list_id = l.id) desc, l.id desc) from (select * from l order by large desc, id desc limit 100) l))
  from f where (select count(*) from l where large) >= 2;
$$;

-- How a list is doing -------------------------------------------------------------------------
create table public.list_days (
  list_id bigint not null references public.lists(id) on delete cascade,
  day date not null,
  opened int not null default 0,
  ticked int not null default 0,
  primary key (list_id, day)
);
comment on table public.list_days is 'How many devices opened a public list of somebody on a day, and how many ticked something without an account. Only numbers: never who.';
alter table public.list_days enable row level security;
revoke all on public.list_days from anon, authenticated;

/* A device opened a list of somebody, or ticked its first thing there. It asks once a day. Kept for ninety days. */
create function public.note_open(p_list bigint, p_ticked boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.lists where id = p_list and owner_id is not null and visibility = 'public' and owner_id is distinct from auth.uid()) then return; end if;
  insert into public.list_days as d (list_id, day, opened, ticked) values (p_list, current_date, case when p_ticked then 0 else 1 end, case when p_ticked then 1 else 0 end)
    on conflict (list_id, day) do update set opened = d.opened + excluded.opened, ticked = d.ticked + excluded.ticked;
  if random() < 0.02 then delete from public.list_days where list_id = p_list and day < current_date - 90; end if;
end $$;

CREATE OR REPLACE FUNCTION public.my_list_stats(p_id bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with l as (select * from public.lists where id = p_id and owner_id = auth.uid()),
  who as (select f.user_id, f.followed_at from l join public.list_follows f on f.list_id = l.id and f.user_id <> l.owner_id),
  open as (select user_id from who where not public.list_progress_hidden(user_id, p_id)),
  enough as (select count(*) >= 10 as yes from open),
  did as (
    select m.entity_id, count(distinct g.user_id)::int as n
    from l join public.list_members m on m.list_id = l.id and not m.excluded
    join public.containment_closure cc on cc.ancestor_id = m.entity_id
    join (select o.user_id, o.entity_id from open join public.log_reach o on o.user_id = open.user_id
          where o.status = 'logged' and o.visibility <> 'private') g on g.entity_id = cc.descendant_id
    where (select yes from enough)
      and not exists (select 1 from public.list_tick_exceptions x where x.user_id = g.user_id and x.list_id = m.list_id and x.entity_id = m.entity_id)
    group by m.entity_id
  ), week as (select coalesce(sum(opened), 0)::int as opened, coalesce(sum(ticked), 0)::int as ticked from l join public.list_days d on d.list_id = l.id and d.day > current_date - 7)
  select jsonb_build_object('name', l.name, 'slug', l.slug, 'followers', (select count(*) from who), 'counted', (select count(*) from open), 'enough', (select yes from enough),
    'opened', week.opened, 'ticked', week.ticked, 'new', (select count(*) from who where followed_at > now() - interval '7 days'),
    'average', case when (select yes from enough) then round((select coalesce(sum(n), 0) from did)::numeric / (select count(*) from open), 1) end,
    'rows', case when (select yes from enough) then (select coalesce(jsonb_agg(jsonb_build_object('id', r.id::text, 'name', r.canonical_name, 'n', r.n) order by r.n desc, r.canonical_name), '[]')
      from (select e.id, e.canonical_name, coalesce(did.n, 0) as n from public.list_members m join public.entities e on e.id = m.entity_id left join did on did.entity_id = e.id
            where m.list_id = l.id and not m.excluded order by 3 desc, 2 limit 500) r) else '[]' end)
  from l, week;
$function$;

-- The first steps on Home ---------------------------------------------------------------------
create table public.first_steps (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
comment on table public.first_steps is 'People who came in through a list of somebody and skipped /start: Home shows them two small steps until they did both or closed it.';
alter table public.first_steps enable row level security;
revoke all on public.first_steps from anon, authenticated;

/* start: they just saved the list they came for. close: the cross. Else null, or which steps are done and the list to follow. */
create function public.my_first_steps(p_do text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.first_steps; v_logged boolean; v_list public.lists; v_follows int;
begin
  if auth.uid() is null then return null; end if;
  if p_do = 'start' then
    -- Only for who is new: one list and no other.
    if (select count(*) from public.list_follows where user_id = auth.uid()) = 1 then insert into public.first_steps (user_id) values (auth.uid()) on conflict do nothing; end if;
    return null;
  elsif p_do = 'close' then
    update public.first_steps set closed_at = now() where user_id = auth.uid();
    return null;
  end if;
  select * into s from public.first_steps where user_id = auth.uid() and closed_at is null;
  if s.user_id is null then return null; end if;
  v_logged := exists (select 1 from public.logs where user_id = auth.uid() and status = 'logged' and created_at > s.created_at);
  select count(*) into v_follows from public.list_follows where user_id = auth.uid();
  if v_logged and v_follows > 1 then return null; end if;
  select l.* into v_list from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
    where t.key = 'country' and l.owner_id is null and l.left_at is null and l.visibility = 'public' and not l.yours_first order by l.id limit 1;
  return jsonb_build_object('logged', v_logged, 'follows', v_follows > 1, 'list', case when v_list.id is not null then jsonb_build_object('id', v_list.id::text, 'name', v_list.name,
    'done', (select count(distinct m.entity_id) from public.list_members m join public.my_reached_entities() r on r.entity_id = m.entity_id where m.list_id = v_list.id and not m.excluded)) end);
end $$;

revoke execute on function public.maker_lists(uuid) from public, anon, authenticated;
revoke execute on function public.my_maker_profile(jsonb), public.my_first_steps(text) from public, anon;
revoke execute on function public.maker_page(text), public.note_open(bigint, boolean) from public;
grant execute on function public.my_maker_profile(jsonb), public.my_first_steps(text) to authenticated;
grant execute on function public.maker_page(text), public.note_open(bigint, boolean) to anon, authenticated;
