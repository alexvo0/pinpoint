-- Who signs up by email says their name themselves, right after the code (Alex, 31 Dec 2026). Until then nothing of the
-- email address shows: before, both the name and the username were made from it. A username is a first name and four
-- numbers, and the first time on Home asks once for a photo and a username of their own.

create table public.first_profile (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text,
  later_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.first_profile is 'New people whose profile isn''t finished: Home asks for it once, then it stands behind the bell. The row goes when it is done.';
comment on column public.first_profile.username is 'The username we made from their name. Empty: they came in by email and never said their name.';
comment on column public.first_profile.later_at is 'When they closed the question on Home.';
alter table public.first_profile enable row level security;
revoke all on public.first_profile from anon, authenticated;

-- "Sam de Vries" is sam4821. Without letters we can use, or without a name, it is traveller4821.
create or replace function public.make_username(p_name text) returns text
language plpgsql set search_path = '' as $$
declare base text; cand text; n int := 0;
begin
  base := left(regexp_replace(lower(extensions.unaccent(split_part(trim(coalesce(p_name, '')), ' ', 1))), '[^a-z0-9]+', '', 'g'), 20);
  if base = '' then base := 'traveller'; end if;
  loop
    n := n + 1;
    -- Six numbers once four are hard to find.
    cand := base || case when n <= 20 then 1000 + floor(random() * 9000)::int else 100000 + floor(random() * 900000)::int end;
    exit when not exists (select 1 from public.profiles where lower(username) = cand) and not exists (select 1 from public.old_usernames where username = cand);
  end loop;
  return cand;
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), nullif(trim(new.raw_user_meta_data->>'name'), '')), 60);
  v_username text := public.make_username(v_name);
begin
  insert into public.profiles (id, username, display_name, avatar_url)
  values (new.id, v_username, coalesce(v_name, 'Traveller'), coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'));
  insert into public.first_profile (user_id, username) values (new.id, case when v_name is not null then v_username end);
  return new;
end $$;

-- Who came in by email before this is asked as well. They keep what they have until they answer.
insert into public.first_profile (user_id)
  select u.id from auth.users u join public.profiles p on p.id = u.id
  where coalesce(trim(u.raw_user_meta_data->>'full_name'), '') = '' and coalesce(trim(u.raw_user_meta_data->>'name'), '') = ''
    and p.display_name = split_part(u.email, '@', 1);

/* Their name. The username follows it, unless they chose one of their own, and what came from the email address leads nowhere any more. */
create function public.my_first_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); v_name text := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 60); v_old text; v_new text; v_mail text;
begin
  if v_name = '' then raise exception 'A name is needed'; end if;
  -- Twice at the same moment is once.
  perform 1 from public.first_profile where user_id = me and username is null for update;
  if not found then return; end if;
  select p.username, regexp_replace(lower(extensions.unaccent(split_part(coalesce(u.email, ''), '@', 1))), '[^a-z0-9]+', '', 'g')
    into v_old, v_mail from public.profiles p join auth.users u on u.id = p.id where p.id = me;
  v_new := case when v_old ~ ('^(traveller|' || left(v_mail, 24) || ')[0-9]*$') then public.make_username(v_name) else v_old end;
  update public.first_profile set username = v_new where user_id = me;
  update public.profiles set display_name = v_name, username = v_new, updated_at = now() where id = me;
  if v_new <> v_old then delete from public.old_usernames where user_id = me and username = lower(v_old); end if;
end $$;

/* What Home still asks of somebody new: null, or their name (`named` false), or a photo and a username. end: they are done with the question, or closed it. */
create function public.my_home_welcome(p_do text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); f public.first_profile; p public.profiles;
begin
  select * into f from public.first_profile where user_id = me and later_at is null;
  if f.user_id is null then return null; end if;
  select * into p from public.profiles where id = me;
  if p_do = 'end' then
    -- Without a name it is asked again the next time.
    if f.username is null then return null; end if;
    if p.username <> f.username or p.avatar_url like me || '/%' then delete from public.first_profile where user_id = me;
    else update public.first_profile set later_at = now() where user_id = me; end if;
    return null;
  end if;
  return jsonb_build_object('named', f.username is not null, 'name', p.display_name, 'username', p.username, 'avatar', p.avatar_url);
end $$;

-- Done in Settings or on the profile: nothing is left to ask.
create function public.first_profile_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.first_profile f where f.user_id = new.id and case when f.username is null then new.display_name <> old.display_name
    else f.later_at is not null and (new.username <> old.username or new.avatar_url is distinct from old.avatar_url) end;
  return null;
end $$;
create trigger profiles_first_done after update of display_name, username, avatar_url on public.profiles for each row execute function public.first_profile_done();

create or replace function public.my_news() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id)
  select jsonb_build_object('at', now(),
    'asks', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'name', p.display_name, 'avatar', p.avatar_url, 'page', p.profile_public,
        'fresh', f.asked_seen_at is null, 'common', (select count(*) from public.friends_in_common(me.id, p.id))) order by f.created_at desc)
      from me join public.friendships f on f.asked = me.id and f.status = 'asked' join public.profiles p on p.id = f.asker), '[]'::jsonb),
    'news', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select y.j || jsonb_build_object('at', y.at) as j, y.at from (
        select coalesce(f.answered_at, f.created_at) as at, jsonb_build_object('id', 'yes ' || p.username, 'kind', 'yes', 'fresh', f.asker_seen_at is null, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_url) as j
        from me join public.friendships f on f.asker = me.id and f.status = 'friends' join public.profiles p on p.id = f.asked
        where coalesce(f.answered_at, f.created_at) > now() - interval '1 month' or f.asker_seen_at is null
        union all
        select n.created_at, jsonb_build_object('id', n.id::text, 'kind', n.kind, 'fresh', n.seen_at is null, 'n', n.n, 'reason', n.reason, 'thing', n.thing,
          'list', jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug))
        from me join public.notices n on n.user_id = me.id join public.lists l on l.id = n.list_id
        where (n.created_at > now() - interval '1 month' or n.seen_at is null)
          -- As the row rule of lists: one that was closed to them meanwhile has no name here any more.
          and (l.visibility <> 'private' or l.owner_id = me.id or public.i_joined(l.id))
        union all
        -- Never new: they closed it on Home themselves (Alex, 31 Dec 2026).
        select f.later_at, jsonb_build_object('id', 'profile', 'kind', 'profile', 'fresh', false)
        from me join public.first_profile f on f.user_id = me.id where f.later_at > now() - interval '1 month') y
      order by y.at desc limit 60) x), '[]'::jsonb))
  from me
$$;

revoke execute on function public.first_profile_done() from public, anon, authenticated;
revoke execute on function public.my_first_name(text), public.my_home_welcome(text) from public, anon;
grant execute on function public.my_first_name(text), public.my_home_welcome(text) to authenticated;
