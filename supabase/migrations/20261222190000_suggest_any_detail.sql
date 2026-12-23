set lock_timeout = '8s';
-- Suggest an edit to any detail of a thing, also one that is still empty -------------------
-- The detail is a key of entity_fields() ('countries', 'aliases', 'summary', 'category', 'a.<attribute>') or 'photo'.
-- Older suggestions of a fact have none; then whoever reviews it picks the fact.
alter table public.suggestions add column field text,
  add constraint suggestions_field_check check (field is null or (kind = 'fact' and entity_id is not null
    and (field in ('countries', 'aliases', 'summary', 'category', 'photo') or field ~ '^a\.[A-Za-z0-9_]{1,60}$')));

create or replace function public.suggest(p_kind text, p_entity bigint, p_list bigint, p_value text, p_note text, p_field text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_list is not null and not exists (select 1 from public.lists where id = p_list and (visibility <> 'private' or owner_id = v_me)) then
    raise exception 'That list does not exist';
  end if;
  if p_entity is not null and not exists (select 1 from public.entities where id = p_entity and status = 'active') then
    raise exception 'That thing does not exist';
  end if;
  if length(trim(coalesce(p_value, ''))) not between 1 and 500 or length(p_note) > 1000 then raise exception 'That is too short or too long'; end if;
  -- One person cannot flood the inbox, also not with several requests at once.
  perform pg_advisory_xact_lock(hashtextextended('suggest' || v_me::text, 0));
  if (select count(*) from public.suggestions where user_id = v_me and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That is a lot for one day. Try again tomorrow';
  end if;
  insert into public.suggestions (user_id, entity_id, list_id, kind, value, note, field)
    values (v_me, p_entity, p_list, p_kind, trim(p_value), nullif(trim(p_note), ''), p_field) returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.suggest(text, bigint, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.suggest(text, bigint, bigint, text, text, text) to authenticated;

-- The version without a detail stays for pages that were open before this went live.
create or replace function public.suggest(p_kind text, p_entity bigint, p_list bigint, p_value text, p_note text) returns bigint
language sql security definer set search_path = '' as $$
  select public.suggest(p_kind, p_entity, p_list, p_value, p_note, null);
$$;

-- The countries of a thing ------------------------------------------------------------------
-- A World Heritage Site with parts has no country of its own: its countries are those of its parts.
create or replace function public.thing_countries(p_id bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', c.natural_key, 'name', c.canonical_name) order by c.canonical_name), '[]')
  from public.entities c
  join public.entity_types t on t.id = c.entity_type_id and t.key in ('country', 'territory')
  where c.id in (
    select g.ancestor_id from public.containment_closure g
    where g.kind = 'geographic' and g.depth > 0 and g.descendant_id in (
      select p_id union all
      select p.descendant_id from public.containment_closure p where p.ancestor_id = p_id and p.kind = 'component' and p.depth > 0));
$$;
revoke execute on function public.thing_countries(bigint) from public;
grant execute on function public.thing_countries(bigint) to anon, authenticated;

-- The same in list rows, on the map and in search. With several countries there is no one flag to show.
do $$
declare d text; o text; n text;
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  o := 'and cc.depth > 0 order by cc.depth, c.id limit 1)),';
  n := 'and cc.depth > 0 order by cc.depth, c.id limit 1),
          (select case jsonb_array_length(tc) when 0 then null when 1 then tc -> 0 ->> ''name'' else jsonb_array_length(tc) || '' countries'' end
           from public.thing_countries(shown.entity_id) tc)),';
  if strpos(d, o) = 0 or strpos(d, '''country'', (select min(c.natural_key)') = 0
     or strpos(d, 'where cc.descendant_id = shown.entity_id and cc.kind = ''geographic''))') = 0 then raise exception 'my_list_page has changed'; end if;
  d := replace(d, o, n);
  d := replace(d, '''country'', (select min(c.natural_key)', '''country'', coalesce((select min(c.natural_key)');
  d := replace(d, 'where cc.descendant_id = shown.entity_id and cc.kind = ''geographic''))', 'where cc.descendant_id = shown.entity_id and cc.kind = ''geographic''),
          (select case when jsonb_array_length(tc) = 1 then tc -> 0 ->> ''code'' end from public.thing_countries(shown.entity_id) tc)))');
  execute d;

  d := pg_get_functiondef('public.my_list_things(bigint,bigint[])'::regprocedure);
  o := '''place'', (select string_agg(p.name';
  if strpos(d, o) = 0 or strpos(d, 'order by ct.key, cc.depth, c.id) p),') = 0 then raise exception 'my_list_things has changed'; end if;
  d := replace(d, o, '''place'', coalesce((select string_agg(p.name');
  d := replace(d, 'order by ct.key, cc.depth, c.id) p),', 'order by ct.key, cc.depth, c.id) p),
      (select case jsonb_array_length(tc) when 0 then null when 1 then tc -> 0 ->> ''name'' else jsonb_array_length(tc) || '' countries'' end
       from public.thing_countries(th.id) tc)),');
  execute d;

  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'search_things';
  if strpos(d, '''country'', (select min(c.natural_key)') = 0 or strpos(d, 'where cc.descendant_id = typed.id and cc.kind = ''geographic''))') = 0 then
    raise exception 'search_things has changed'; end if;
  d := replace(d, '''country'', (select min(c.natural_key)', '''country'', coalesce((select min(c.natural_key)');
  d := replace(d, 'where cc.descendant_id = typed.id and cc.kind = ''geographic''))', 'where cc.descendant_id = typed.id and cc.kind = ''geographic''),
      (select case when jsonb_array_length(tc) = 1 then tc -> 0 ->> ''code'' end from public.thing_countries(typed.id) tc)))');
  execute d;
end $$;

-- The inbox, with the detail each suggestion is about. All facts count as one type.
create or replace function public.admin_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'suggestions', (select coalesce(jsonb_agg(x order by x ->> 'at'), '[]') from (
      select jsonb_build_object('id', s.id::text, 'kind', s.kind, 'field', s.field, 'value', s.value, 'note', s.note, 'at', s.created_at, 'who', p.username,
        'entity', case when e.id is not null then jsonb_build_object('id', e.id::text, 'name', e.canonical_name, 'type', et.key,
          'fields', public.entity_fields(e.id), 'countries', public.thing_countries(e.id),
          'parts', exists (select 1 from public.containment_edges ce where ce.parent_id = e.id and ce.kind = 'component'), 'logs', (select count(distinct user_id) from public.logs where entity_id = e.id),
          'lists', (select coalesce(jsonb_agg(ml.name order by ml.name), '[]') from public.list_members mm join public.lists ml on ml.id = mm.list_id where mm.entity_id = e.id and not mm.excluded)) end,
        'list', case when l.id is not null then jsonb_build_object('id', l.id::text, 'name', l.name, 'description', l.description, 'type', lt.key) end) as x
      from (select o.*, row_number() over (partition by o.entity_id is null, o.kind, case when o.field like 'a.%' then null else o.field end order by o.created_at, o.id) as n
        from public.suggestions o where o.status = 'open') s
      left join public.profiles p on p.id = s.user_id
      left join public.entities e on e.id = s.entity_id left join public.entity_types et on et.id = e.entity_type_id
      left join public.lists l on l.id = s.list_id left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types lt on lt.id = c.entity_type_id
      where s.n <= 100) q),
    'counts', (select coalesce(jsonb_agg(jsonb_build_object('thing', c.thing, 'kind', c.kind, 'field', c.field, 'n', c.n)), '[]')
      from (select entity_id is not null as thing, kind, case when field like 'a.%' then null else field end as field, count(*) as n
        from public.suggestions where status = 'open' group by 1, 2, 3) c),
    'lists', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'description', l.description, 'type', t.key, 'who', p.username, 'again', l.reviewed_at is not null,
        'things', (select count(*) from public.list_members m where m.list_id = l.id and not m.excluded)) order by l.id), '[]')
      from public.lists l left join public.profiles p on p.id = l.owner_id
      left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types t on t.id = c.entity_type_id
      where l.review_state = 'waiting'));
end $$;
