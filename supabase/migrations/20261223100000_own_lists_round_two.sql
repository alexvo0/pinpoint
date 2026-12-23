-- Own lists, round two (Alex's choices of 22 Dec 2026): an icon, a line by the maker for each thing, your own version of
-- a list, reporting, messages, what followers did, and lists that stay with their followers when the maker takes them back.

set lock_timeout = '5s';

alter table public.lists
  add column icon text check (icon ~ '^[A-Za-z]{2,40}$'),
  add column hue text check (hue ~ '^[a-z]{2,20}$'),
  add column left_at timestamptz,
  add column taken_down_at timestamptz,
  add column copied_from bigint references public.lists(id) on delete set null;
comment on column public.lists.icon is 'Icon the maker picked, with hue its colour (names in src/lib/categories.ts). Null = those of its category.';
comment on column public.lists.left_at is 'The maker removed this list or made it private: a copy without a maker, that only the people who followed it see.';
comment on column public.lists.taken_down_at is 'Pinpoint took it out of sight after a report. Its maker keeps it, but cannot make it public.';
comment on column public.lists.copied_from is 'The list this one started from. Not shown, and nothing follows from it.';
create index lists_copied_from_idx on public.lists (copied_from) where copied_from is not null;

alter table public.list_members add column note text check (length(note) between 1 and 200);
comment on column public.list_members.note is 'Why it is on the list, in the words of the maker.';

alter table public.suggestions drop constraint suggestions_kind_check,
  add constraint suggestions_kind_check check (kind in ('name', 'place', 'fact', 'double', 'missing', 'not_here', 'text', 'category', 'other', 'report'));
alter table public.tick_explained drop constraint tick_explained_subject_check,
  add constraint tick_explained_subject_check check (subject in ('list', 'entity', 'share'));

-- Lists that stay with their followers -------------------------------------------------------
-- A function, because the policies on lists and list_follows would otherwise read each other.
create function public.i_follow(p_list bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.list_follows where list_id = p_list and user_id = auth.uid());
$$;
drop policy "lists readable" on public.lists;
create policy "lists readable" on public.lists for select to anon, authenticated
  using (visibility <> 'private' or owner_id = (select auth.uid()) or (left_at is not null and public.i_follow(id)));

-- Gives the other followers of a list a copy of their own, as it is now. Their part, pins and unticked things go along.
create function public.leave_behind(l public.lists) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cat int; v_new bigint;
begin
  if not exists (select 1 from public.list_follows where list_id = l.id and user_id <> l.owner_id) then return; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class)
    select 'made_' || replace(gen_random_uuid()::text, '-', ''), name, entity_type_id, size_class from public.catalogues where id = l.catalogue_id returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, description, kind, visibility, default_order, order_locked, icon, hue, left_at)
    values (v_cat, l.name, public.free_slug(l.name, null), l.description, 'manual', 'private', l.default_order, true, l.icon, l.hue, now()) returning id into v_new;
  insert into public.list_members (list_id, entity_id, ordinal, rank, pinned, note)
    select v_new, entity_id, ordinal, rank, pinned, note from public.list_members where list_id = l.id and not excluded;
  insert into public.list_themes (list_id, theme_id) select v_new, theme_id from public.list_themes where list_id = l.id;
  insert into public.list_log_fields (list_id, field_key, placement, position)
    select v_new, field_key, placement, position from public.list_log_fields where list_id = l.id;
  update public.list_follows set list_id = v_new where list_id = l.id and user_id <> l.owner_id;
  update public.user_list_settings set list_id = v_new where list_id = l.id and user_id <> l.owner_id;
  update public.list_tick_exceptions set list_id = v_new where list_id = l.id and user_id <> l.owner_id;
  perform public.refresh_list(v_new);
end $$;

-- Nobody can find such a list again, so it goes with its last follower.
create function public.list_unfollowed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[]; v_cat int;
begin
  if not exists (select 1 from public.lists where id = old.list_id and left_at is not null)
    or exists (select 1 from public.list_follows where list_id = old.list_id) then return null; end if;
  select array_agg(entity_id) into v_ids from public.list_members where list_id = old.list_id;
  delete from public.lists where id = old.list_id returning catalogue_id into v_cat;
  delete from public.catalogues where id = v_cat;
  perform public.settle_added(v_ids);
  return null;
end $$;
create trigger list_unfollowed after delete on public.list_follows for each row execute function public.list_unfollowed();

-- Messages to the maker ------------------------------------------------------------------------
create table public.notices (
  id bigint generated by default as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  list_id bigint not null references public.lists(id) on delete cascade,
  kind text not null check (kind in ('approved', 'declined', 'taken_down', 'followers', 'suggested')),
  n int not null default 1,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
comment on table public.notices is 'What happened to a list somebody made. Shown on their profile until they saw it. n: how many followers, or suggestions.';
create index notices_user_idx on public.notices (user_id, created_at desc) where seen_at is null;
create index notices_list_idx on public.notices (list_id);
-- Each number of followers is a message once, also when people leave and come back.
create unique index notices_followers_once on public.notices (list_id, n) where kind = 'followers';
create unique index notices_suggested_once on public.notices (list_id) where kind = 'suggested' and seen_at is null;
alter table public.notices enable row level security;
revoke all on public.notices from anon, authenticated;
grant select, update (seen_at) on public.notices to authenticated;
create policy "own notices" on public.notices for select to authenticated using (user_id = (select auth.uid()));
create policy "own notices seen" on public.notices for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.list_followed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.queue_when_followed(new.list_id);
  insert into public.notices (user_id, list_id, kind, n)
    select l.owner_id, l.id, 'followers', s.n
    from public.lists l, lateral (select count(*) as c from public.list_follows f where f.list_id = l.id and f.user_id <> l.owner_id) x,
      lateral (select max(m) as n from unnest(array[10, 100, 1000]) m where m <= x.c) s
    where l.id = new.list_id and l.owner_id is not null and l.visibility = 'public' and s.n is not null
    on conflict do nothing;
  return null;
end $$;

-- The maker's own functions ------------------------------------------------------------------------
create function public.my_list_note(p_list bigint, p_entity bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_new text := nullif(trim(regexp_replace(p_note, '\s+', ' ', 'g')), ''); v_old text;
begin
  l := public.own_list(p_list);
  if length(v_new) > 200 then raise exception 'Keep it under 200 letters'; end if;
  select note into v_old from public.list_members where list_id = p_list and entity_id = p_entity and not excluded;
  if not found then raise exception 'That thing is not on this list'; end if;
  if v_new is not distinct from v_old then return; end if;
  update public.list_members set note = v_new where list_id = p_list and entity_id = p_entity;
  perform public.note_own_edit(l, 'list_note', p_entity, (select canonical_name from public.entities where id = p_entity) || ': ' || coalesce(v_new, 'line removed'),
    jsonb_build_object('note', v_old));
end $$;

-- A loose copy of a list you can see, private and yours. The lines of the other maker stay behind.
create function public.my_copy_list(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); s public.lists; l public.lists; v_cat int;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into s from public.lists x where x.id = p_id and (x.visibility <> 'private' or x.owner_id = v_me or x.left_at is not null and public.i_follow(x.id));
  if s.id is null then raise exception 'That list does not exist'; end if;
  if (select count(*) from public.list_members where list_id = p_id and not excluded) > 5000 then raise exception 'This list is too long to make your own'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own list' || v_me::text, 0));
  if (select count(*) from public.lists where owner_id = v_me) >= 200 then raise exception 'You can make up to 200 lists'; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class)
    select 'made_' || replace(gen_random_uuid()::text, '-', ''), 'Made in the app', entity_type_id, 'finite' from public.catalogues where id = s.catalogue_id returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, kind, visibility, owner_id, default_order, icon, hue, copied_from)
    values (v_cat, s.name, public.free_slug(s.name, null), 'manual', 'private', v_me, s.default_order, s.icon, s.hue, s.id) returning * into l;
  insert into public.list_members (list_id, entity_id, ordinal, rank, pinned)
    select l.id, entity_id, ordinal, rank, true from public.list_members where list_id = p_id and not excluded;
  perform public.write_list_details(l.id, public.list_own_details(p_id));
  if public.list_category(p_id) = 'other' then
    insert into public.list_themes (list_id, theme_id) select l.id, theme_id from public.list_themes where list_id = p_id;
  end if;
  insert into public.list_follows (user_id, list_id, position)
    select v_me, l.id, coalesce(max(position), -1) + 1 from public.list_follows where user_id = v_me;
  perform public.refresh_list(l.id);
  return jsonb_build_object('id', l.id::text, 'slug', l.slug);
end $$;

-- For "Add to your lists" on a thing: every list you made, newest first, and whether this is on it.
create function public.my_lists_for(p_entity bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'category', t.key, 'icon', l.icon, 'hue', l.hue,
    'on', exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = p_entity and not m.excluded)) order by l.created_at desc, l.id desc), '[]')
  from public.lists l left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types t on t.id = c.entity_type_id
  where l.owner_id = (select auth.uid());
$$;

-- "We have this already": the list of ours, or the part of one, that is nearly the same as these things.
-- Nearly: four in five of both. Under five things it could be anything.
create function public.my_same_list(p_ids bigint[]) returns jsonb
language sql stable set search_path = '' as $$
  with want as (select distinct i as id from unnest(p_ids[1:500]) i), n as (select count(*)::numeric as n from want),
  hit as (
    select m.list_id, null::bigint as place_id, count(*)::numeric as same,
      (select count(*) from public.list_members a where a.list_id = m.list_id and not a.excluded) as total
    from want join public.list_members m on m.entity_id = want.id and not m.excluded group by m.list_id
    union all
    select p.list_id, p.place_id, count(*), max(c.members)
    from want join public.list_member_places p on p.entity_id = want.id
    join public.list_place_counts c on c.list_id = p.list_id and c.place_id = p.place_id group by p.list_id, p.place_id
  )
  select jsonb_build_object('slug', l.slug, 'name', l.name, 'part', e.id::text, 'part_name', e.canonical_name, 'total', h.total)
  from hit h cross join n join public.lists l on l.id = h.list_id and l.is_official and l.visibility = 'public' and l.derived_from_entity_id is null
  left join public.entities e on e.id = h.place_id
  where n.n >= 5 and h.same >= 0.8 * n.n and h.same >= 0.8 * h.total
  order by h.same / greatest(n.n, h.total) desc, h.place_id is not null, h.list_id limit 1;
$$;

-- What the followers of your list did: totals, and only from ten of them, so nobody can be picked out.
-- Private logs, and people who hide their progress on this list, are left out.
create function public.my_list_stats(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with l as (select * from public.lists where id = p_id and owner_id = auth.uid()),
  who as (select f.user_id from l join public.list_follows f on f.list_id = l.id and f.user_id <> l.owner_id),
  open as (select user_id from who where not public.list_progress_hidden(user_id, p_id)),
  enough as (select count(*) >= 10 as yes from open),
  did as (
    select m.entity_id, count(distinct g.user_id)::int as n
    from l join public.list_members m on m.list_id = l.id and not m.excluded
    join public.containment_closure cc on cc.ancestor_id = m.entity_id
    join (select o.user_id, coalesce(mg.surviving_id, o.entity_id) as entity_id from open join public.logs o on o.user_id = open.user_id
          left join public.entity_merges mg on mg.merged_id = o.entity_id and mg.unmerged_at is null
          where o.status = 'logged' and o.visibility <> 'private') g on g.entity_id = cc.descendant_id
    where (select yes from enough)
      and not exists (select 1 from public.list_tick_exceptions x where x.user_id = g.user_id and x.list_id = m.list_id and x.entity_id = m.entity_id)
    group by m.entity_id
  )
  select jsonb_build_object('name', l.name, 'slug', l.slug, 'followers', (select count(*) from who), 'counted', (select count(*) from open), 'enough', (select yes from enough),
    'rows', case when (select yes from enough) then (select coalesce(jsonb_agg(jsonb_build_object('id', r.id::text, 'name', r.canonical_name, 'n', r.n) order by r.n desc, r.canonical_name), '[]')
      from (select e.id, e.canonical_name, coalesce(did.n, 0) as n from public.list_members m join public.entities e on e.id = m.entity_id left join did on did.entity_id = e.id
            where m.list_id = l.id and not m.excluded order by 3 desc, 2 limit 500) r) else '[]' end)
  from l;
$$;

-- What people suggested for your list, without who. The maker can settle one; the back-end sees the same ones.
create function public.my_list_suggestions(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id::text, 'kind', x.kind, 'value', x.value, 'note', x.note) order by x.id), '[]')
  from (select s.* from public.suggestions s join public.lists l on l.id = s.list_id
        where s.list_id = p_list and l.owner_id = auth.uid() and s.status = 'open' and s.kind <> 'report' order by s.id limit 50) x;
$$;
create function public.my_settle_suggestion(p_id bigint, p_used boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.suggestions s set status = case when p_used then 'accepted' else 'declined' end, decided_by = auth.uid(), decided_at = now()
    from public.lists l where s.id = p_id and l.id = s.list_id and l.owner_id = auth.uid() and s.status = 'open' and s.kind <> 'report';
  if not found then raise exception 'Someone decided on this one already'; end if;
end $$;

-- The back-end ----------------------------------------------------------------------------------------
create function public.admin_take_down(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_ids bigint[];
begin
  perform public.require_admin();
  select * into l from public.lists where id = p_id for update;
  if l.owner_id is null then raise exception 'Only for lists that people made'; end if;
  if l.visibility = 'private' then raise exception 'Its maker took this list back'; end if;
  update public.lists set visibility = 'private', taken_down_at = now(), review_state = 'declined', reviewed_at = now(), reviewed_by = auth.uid() where id = p_id;
  select array_agg(entity_id) into v_ids from public.list_members where list_id = p_id;
  perform public.settle_added(v_ids);
  perform public.refresh_list(p_id);
  insert into public.notices (user_id, list_id, kind) values (l.owner_id, p_id, 'taken_down');
  return public.note_edit('take_down', null, p_id, l.name, null, jsonb_build_object('review_state', l.review_state, 'reviewed_at', l.reviewed_at, 'reviewed_by', l.reviewed_by));
end $$;

-- Small changes to bigger functions. The rest of each stays whatever the latest version is.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$
declare
  v_save regprocedure := 'public.my_save_list(bigint,jsonb)';
  v_undo regprocedure := 'public.admin_undo(bigint)';
  v_own regprocedure := 'public.my_own_list(bigint,text,int,int)';
begin
  -- Icon and colour. They come from a fixed set, so they say nothing that needs a check and never send a list back.
  perform pg_temp.patch(v_save, '''details'', ''visibility''))', '''details'', ''visibility'', ''icon'', ''hue''))');
  perform pg_temp.patch(v_save, '''visibility'', l.visibility);', '''visibility'', l.visibility, ''icon'', l.icon, ''hue'', l.hue);');
  perform pg_temp.patch(v_save, 'v_new - ''visibility''', 'v_new - ''{visibility,icon,hue}''::text[]');
  perform pg_temp.patch(v_save, 'name = case when v_new ? ''name''', 'icon = case when v_new ? ''icon'' then v_new ->> ''icon'' else icon end, hue = case when v_new ? ''hue'' then v_new ->> ''hue'' else hue end,
    name = case when v_new ? ''name''');
  perform pg_temp.patch(v_save, 'if v_new ->> ''visibility'' = ''public'' and not exists', 'if v_new ->> ''visibility'' = ''public'' and l.taken_down_at is not null then raise exception ''We took this list out of sight, so only you can see it''; end if;
  if v_new ->> ''visibility'' = ''public'' and not exists');
  -- Followers keep a list that its maker takes back.
  perform pg_temp.patch(v_save, 'if v_new ? ''visibility'' then
    select array_agg', 'if v_new ? ''visibility'' then
    if v_new ->> ''visibility'' = ''private'' then perform public.leave_behind(l); end if;
    select array_agg');
  perform pg_temp.patch('public.my_delete_list(bigint)', 'delete from public.lists where id = p_id;', 'if l.visibility <> ''private'' then perform public.leave_behind(l); end if;
  delete from public.lists where id = p_id;');
  perform pg_temp.patch('public.settle_added(bigint[])', 'l.visibility <> ''private''', '(l.visibility <> ''private'' or l.left_at is not null)');
  perform pg_temp.patch('public.admin_lists(text,text,int,int)', 'where l.derived_from_entity_id is null', 'where l.derived_from_entity_id is null and l.left_at is null');
  -- What others added to a public list can go on yours too.
  perform pg_temp.patch('public.put_on_own_list(public.lists,jsonb)', '(e.status = ''active'' or', '(e.status in (''active'', ''unchecked'') or');

  perform pg_temp.patch(v_own, 'select lm.rank, lm.ordinal,', 'select lm.rank, lm.ordinal, lm.note,');
  perform pg_temp.patch(v_own, '''rank'', rank,', '''rank'', rank, ''note'', note,');
  perform pg_temp.patch(v_own, '''public'', l.visibility <> ''private'',', '''public'', l.visibility <> ''private'', ''icon'', l.icon, ''hue'', l.hue, ''taken_down'', l.taken_down_at is not null,');
  perform pg_temp.patch('public.my_list_page(bigint,bigint,text,text,text,int,int)', '''via'', (select jsonb_build_object',
    '''note'', (select nt.note from public.list_members nt where nt.list_id = p_list_id and nt.entity_id = shown.entity_id), ''via'', (select jsonb_build_object');
  perform pg_temp.patch('public.profile_page(text)', 'select l.id, l.name, l.slug,', 'select l.id, l.name, l.slug, l.icon, l.hue,');
  perform pg_temp.patch('public.profile_page(text)', '''category'', sh.category,', '''category'', sh.category, ''icon'', sh.icon, ''hue'', sh.hue,');

  -- A list we did not approve leaves Explore and search; its link keeps working.
  perform pg_temp.patch('public.search_lists(text,int)', 'l.visibility = ''public''', 'l.visibility = ''public'' and l.review_state <> ''declined''');

  perform pg_temp.patch('public.suggest(text,bigint,bigint,text,text,text)', 'return v_id;', 'if p_kind = ''report'' then
    if not exists (select 1 from public.lists where id = p_list and owner_id is not null and owner_id <> v_me) then raise exception ''You can only report a list somebody else made''; end if;
  else
    insert into public.notices (user_id, list_id, kind) select owner_id, id, ''suggested'' from public.lists where id = p_list and owner_id <> v_me
      on conflict (list_id) where kind = ''suggested'' and seen_at is null do update set n = public.notices.n + 1, created_at = now();
  end if;
  return v_id;');
  perform pg_temp.patch('public.admin_review_list(bigint,boolean)', 'return public.note_edit(', 'insert into public.notices (user_id, list_id, kind)
    select l.owner_id, p_id, case when p_approve then ''approved'' else ''declined'' end where l.owner_id is not null;
  return public.note_edit(');
  perform pg_temp.patch('public.admin_decide(bigint,boolean,jsonb,text)', 'when ''list'' then', 'when ''take_down'' then v_edit := public.admin_take_down((p_op ->> ''id'')::bigint);
      when ''list'' then');
  perform pg_temp.patch(v_undo, 'when h.action = ''new_list'' then n.list_id = h.list_id', 'when h.action = ''list_note'' then n.list_id = h.list_id and n.action = ''list_note'' and n.entity_id = h.entity_id
        when h.action = ''take_down'' then n.list_id = h.list_id and n.action in (''take_down'', ''approve'', ''decline'')
        when h.action = ''new_list'' then n.list_id = h.list_id');
  perform pg_temp.patch(v_undo, 'elsif h.action = ''list_order'' then', 'elsif h.action = ''list_note'' then
    update public.list_members set note = b ->> ''note'' where list_id = h.list_id and entity_id = h.entity_id;
  elsif h.action = ''take_down'' then
    update public.lists set visibility = ''public'', taken_down_at = null, review_state = b ->> ''review_state'', reviewed_at = (b ->> ''reviewed_at'')::timestamptz,
      reviewed_by = (b ->> ''reviewed_by'')::uuid where id = h.list_id;
    select array_agg(entity_id) into v_ids from public.list_members where list_id = h.list_id;
    perform public.settle_added(v_ids);
    perform public.refresh_list(h.list_id);
  elsif h.action = ''list_order'' then');
  -- The lines of the maker: all of them at the first check, after that the ones that changed.
  perform pg_temp.patch('public.admin_list_changes(bigint)', '''reordered'', exists', '''notes'', (select coalesce(jsonb_agg(jsonb_build_object(''name'', e.canonical_name, ''note'', m.note) order by e.canonical_name), ''[]'')
        from l join public.list_members m on m.list_id = l.id and not m.excluded join public.entities e on e.id = m.entity_id
        where l.reviewed_at is null and m.note is not null or m.entity_id in (select entity_id from ed where action = ''list_note'')),
      ''reordered'', exists');
end $$;
drop function pg_temp.patch(regprocedure, text, text);

-- Function access. Supabase grants every new function to everyone, so take that back first.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('i_follow', 'leave_behind', 'list_unfollowed', 'my_list_note', 'my_copy_list', 'my_lists_for', 'my_same_list', 'my_list_stats', 'my_list_suggestions', 'my_settle_suggestion', 'admin_take_down')
  loop execute format('revoke execute on function %s from public, anon, authenticated', f); end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('i_follow', 'my_list_note', 'my_copy_list', 'my_lists_for', 'my_same_list', 'my_list_stats', 'my_list_suggestions', 'my_settle_suggestion', 'admin_take_down')
  loop execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
-- The policy on lists asks this for signed-out visitors as well; they follow nothing.
grant execute on function public.i_follow(bigint) to anon;
