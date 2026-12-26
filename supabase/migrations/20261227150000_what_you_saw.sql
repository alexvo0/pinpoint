-- Venues (Alex, 26 Dec 2026): a stadium, arena, concert hall or theatre is one thing, a venue. The lists it is on say what
-- happens there: Madison Square Garden stands under Basketball, Ice hockey and Concerts. A log can say what somebody saw
-- (fields.saw, keys of categories), and then it only counts on the lists about that. Without an answer it counts on all.
set lock_timeout = '8s';

update public.entity_types set name = 'Venue', plural = 'venues', words = 'stadiums, grounds, arenas, venues, sports venues, concert halls, theatres' where key = 'stadium';

-- A list of venues opens on what is near.
alter table public.lists drop constraint if exists lists_default_order_check;
alter table public.lists add constraint lists_default_order_check
  check (default_order in ('rank', 'season', 'newest', 'oldest', 'nearest', 'near', 'visited', 'logged', 'az')) not valid;
alter table public.lists validate constraint lists_default_order_check;

insert into public.log_field_defs (key, label, input_type, storage, description) values
  ('saw', 'What did you see?', 'select', 'fields', 'What somebody saw at a venue with several categories, as keys of categories, or "else". The answers are the lists of ours that the venue is on.')
  on conflict (key) do nothing;
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position, label_override)
  select t.id, x.field, x.place, x.pos, x.label from public.entity_types t
  cross join (values ('saw', 'first', 0, null), ('acts', 'first', 0, 'Who did you see?')) x(field, place, pos, label)
  -- The Royal Albert Hall was here already, as a landmark.
  where t.key in ('stadium', 'wonder') on conflict do nothing;

-- The lists of ours that say what happens at a venue: with a category of their own, and venues on them.
create function public.venue_lists() returns table (list_id bigint, category text)
language sql stable security definer set search_path = '' as $$
  select l.id, k.key from public.lists l
  join public.entity_types k on k.id = l.category_id
  join public.catalogues c on c.id = l.catalogue_id
  join public.entity_types t on t.id = c.entity_type_id and t.key = 'stadium'
  where l.owner_id is null and l.left_at is null
$$;
comment on function public.venue_lists() is 'Our lists of venues with the category they are about. Things on them ask what somebody saw.';

-- What happens at these places, for who may see the lists. Biggest list first.
create function public.venue_uses(p_ids bigint[]) returns table (entity_id bigint, uses text[])
language sql stable set search_path = '' as $$
  select x.entity_id, array_agg(x.category order by x.size desc, x.category) from (
    select m.entity_id, v.category, max(z.members) as size
    from unnest(p_ids) i(id)
    cross join lateral (select lm.list_id, lm.entity_id from public.list_members lm where lm.entity_id = i.id and not lm.excluded offset 0) m
    join public.venue_lists() v on v.list_id = m.list_id
    join public.lists l on l.id = m.list_id and l.visibility = 'public'
    left join public.list_sizes z on z.list_id = m.list_id
    group by 1, 2) x
  group by x.entity_id
$$;

-- What doesn't count on a list because of what somebody saw is an exception like any other, made and removed by this rule,
-- so every count, tick, profile and map applies it already.
alter table public.list_tick_exceptions add column if not exists by_rule boolean not null default false;
comment on column public.list_tick_exceptions.by_rule is 'Follows from what they saw there (settle_saw()), not unticked by hand.';

create or replace function public.clear_tick_exceptions() returns trigger language plpgsql set search_path = '' as $$
begin
  delete from public.list_tick_exceptions
  where user_id = new.user_id and entity_id in (new.entity_id, public.resolve_entity(new.entity_id)) and not by_rule;
  return null;
end $$;

create function public.settle_saw(p_user uuid, p_things bigint[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.list_tick_exceptions x where x.user_id = p_user and x.entity_id = any (p_things) and x.by_rule;
  insert into public.list_tick_exceptions (user_id, list_id, entity_id, by_rule)
  select p_user, s.list_id, s.entity_id, true from (
    select v.list_id, m.entity_id, v.category from unnest(p_things) i(id)
    cross join lateral (select lm.list_id, lm.entity_id from public.list_members lm where lm.entity_id = i.id and not lm.excluded offset 0) m
    join public.venue_lists() v on v.list_id = m.list_id) s
  join (
    -- What each visit says: their own answer, or a concert or musical that names this venue. Null: nothing.
    select r.entity_id, case when r.linked then case t.key when 'artist' then array['artist'] when 'musical' then array['musical'] end
      when jsonb_typeof(l.fields -> 'saw') = 'array' and l.fields -> 'saw' <> '[]' then array(select jsonb_array_elements_text(l.fields -> 'saw')) end as saw
    from public.log_reach r join public.logs l on l.id = r.log_id
    join public.entities e on e.id = r.thing_id join public.entity_types t on t.id = e.entity_type_id
    where r.user_id = p_user and r.status = 'logged' and r.entity_id = any (p_things)) a on a.entity_id = s.entity_id
  group by s.list_id, s.entity_id, s.category
  having bool_and(a.saw is not null and s.category <> all (a.saw))
  on conflict do nothing
$$;
comment on function public.settle_saw(uuid, bigint[]) is 'Keeps the exceptions that follow from what somebody saw at these venues.';

-- A log changed: the thing itself and the venue it names. After logs_keep_links, which writes the links.
create function public.log_settle_saw() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  if tg_op = 'UPDATE' and new.fields is not distinct from old.fields and new.status = old.status and new.entity_id = old.entity_id then return null; end if;
  select array_agg(distinct public.resolve_entity(x)) into v_ids from (
    select unnest(case tg_op when 'INSERT' then array[new.entity_id] when 'DELETE' then array[old.entity_id] else array[new.entity_id, old.entity_id] end)
    union select (l.f #>> '{venue,id}')::bigint
      from unnest(case tg_op when 'INSERT' then array[new.fields] when 'DELETE' then array[old.fields] else array[new.fields, old.fields] end) l(f)
      where l.f #>> '{venue,id}' ~ '^\d{1,18}$') i(x);
  -- Most things are on no list of venues and have nothing to settle.
  select array_agg(i.x) into v_ids from unnest(v_ids) i(x)
    where exists (select 1 from public.list_members m join public.venue_lists() v on v.list_id = m.list_id where m.entity_id = i.x)
      or exists (select 1 from public.list_tick_exceptions e where e.entity_id = i.x and e.by_rule);
  if v_ids is not null then perform public.settle_saw(case tg_op when 'DELETE' then old.user_id else new.user_id end, v_ids); end if;
  return null;
end $$;
create trigger logs_settle_saw after insert or delete or update of fields, status, entity_id on public.logs
  for each row execute function public.log_settle_saw();

-- A thing came on a list of venues, or a list got its category: what people saw there before counts for it at once.
create function public.settle_saw_of(p_things bigint[]) returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select l.user_id, array_agg(distinct i.id) as ids from unnest(p_things) i(id)
    join lateral (select x.user_id from public.log_reach x where x.entity_id = i.id and x.status = 'logged' offset 0) l on true group by l.user_id
  loop perform public.settle_saw(r.user_id, r.ids); end loop;
end $$;
create function public.members_settle_saw() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  -- Only things somebody logged or named in a log: a load of thousands has hardly any.
  select array_agg(distinct c.entity_id) into v_ids from changed c join public.venue_lists() v on v.list_id = c.list_id
    where exists (select 1 from public.logs l where l.entity_id = c.entity_id offset 0) or exists (select 1 from public.log_links k where k.entity_id = c.entity_id offset 0);
  if v_ids is not null then perform public.settle_saw_of(v_ids); end if;
  return null;
end $$;
create trigger list_members_settle_saw after insert on public.list_members referencing new table as changed
  for each statement execute function public.members_settle_saw();
create function public.list_settle_saw() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.list_tick_exceptions where list_id = new.id and by_rule;
  perform public.settle_saw_of(array(select m.entity_id from public.list_members m where m.list_id = new.id
    and (exists (select 1 from public.logs l where l.entity_id = m.entity_id offset 0) or exists (select 1 from public.log_links k where k.entity_id = m.entity_id offset 0))));
  return null;
end $$;
create trigger lists_settle_saw after update of category_id on public.lists for each row
  when (old.category_id is distinct from new.category_id) execute function public.list_settle_saw();
-- Two venues became one, or two again.
create function public.merges_settle_saw() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.settle_saw_of(array[new.merged_id, new.surviving_id]);
  return null;
end $$;
create trigger merges_settle_saw after insert or update of unmerged_at on public.entity_merges for each row execute function public.merges_settle_saw();

-- Unticking on a list about one category takes off only what they saw of that. A log with nothing but that answer is bare.
drop function public.my_tick(bigint, boolean);
create function public.my_tick(p_entity bigint, p_on boolean, p_saw text default null) returns text
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid(); v_ids bigint[];
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_entity, 0));
  if p_on then
    insert into public.logs (user_id, entity_id, status, visibility)
      select me, p_entity, 'logged', 'friends'
      where not exists (select 1 from public.logs where user_id = me and entity_id = p_entity and status = 'logged');
    return 'ok';
  end if;
  select array_agg(l.id) into v_ids from public.logs l where l.user_id = me and l.entity_id = p_entity and l.status = 'logged'
    and (p_saw is null or coalesce(l.fields -> 'saw', '[]') = '[]' or l.fields -> 'saw' ? p_saw);
  if exists (
    select 1 from public.logs l where l.id = any (v_ids)
      and (l.occurred_on is not null or l.rating is not null or coalesce(l.note, '') <> '' or l.mode <> 'default' or l.fields - 'saw' <> '{}'
        or exists (select 1 from public.log_prices c where c.log_id = l.id)
        or exists (select 1 from public.log_companions c where c.log_id = l.id)
        or exists (select 1 from public.log_photos p where p.log_id = l.id))) then
    return 'has-details';
  end if;
  -- They saw something else there as well: that stays.
  update public.logs l set fields = jsonb_set(l.fields, '{saw}', (l.fields -> 'saw') - p_saw), updated_at = now()
    where l.id = any (v_ids) and p_saw is not null and jsonb_array_length(coalesce(l.fields -> 'saw', '[]')) > 1;
  delete from public.logs l where l.id = any (v_ids)
    and (p_saw is null or coalesce(l.fields -> 'saw', '[]') = '[]' or l.fields -> 'saw' = jsonb_build_array(p_saw));
  return 'ok';
end $$;

do $do$
declare d text; o text; n text;
begin
  -- Details filled in after a tick go to that tick, also when it says what they saw.
  d := pg_get_functiondef('public.my_save_log(jsonb)'::regprocedure);
  o := 'coalesce(l.note, '''') = '''' and l.fields = ''{}''';
  if strpos(d, o) = 0 then raise exception 'my_save_log() has changed, look at this step again'; end if;
  execute replace(d, o, 'coalesce(l.note, '''') = '''' and l.fields - ''saw'' = ''{}''');
  -- The pop-up behind the plus knows what to ask.
  d := pg_get_functiondef('public.my_log_things(text, double precision, double precision)'::regprocedure);
  o := '''way'', wy.way, ''done'''; n := '''uses'', (select u.uses from public.venue_uses(array[t.id]) u), ' || o;
  if strpos(d, o) = 0 then raise exception 'my_log_things() has changed, look at this step again'; end if;
  execute replace(d, o, n);
end $do$;

-- The list that waits is about more than stadiums now: every ground with regular rugby.
update public.list_drafts set name = 'Rugby venues' where status = 'waiting' and key = 'rugby_stadiums' and name = 'Rugby stadiums';

revoke execute on function public.settle_saw(uuid, bigint[]), public.settle_saw_of(bigint[]), public.log_settle_saw(), public.members_settle_saw(),
  public.list_settle_saw(), public.merges_settle_saw() from public, anon, authenticated;
revoke execute on function public.my_tick(bigint, boolean, text) from public, anon;
grant execute on function public.my_tick(bigint, boolean, text) to authenticated;
grant execute on function public.venue_lists(), public.venue_uses(bigint[]) to anon, authenticated;
