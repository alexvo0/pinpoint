-- What a detail of a thing can say, in one place (Alex, 31 Dec 2026): "Indoor or outdoor" is picked, never typed. A row is one detail
-- of a kind of thing, or of a category (tennis tournaments). `asked` puts it in the form that adds a missing one, never as a must.
-- Without answers of its own a picked detail offers those in use (the makes of cars, from category_types).
-- "Both" stands for all other answers: a track that is indoor and outdoor is found under either.
set local lock_timeout = '8s';

create table public.detail_answers (
  entity_type_id int not null references public.entity_types (id) on delete cascade,
  key text not null check (key ~ '^[A-Za-z0-9_]{1,60}$'),
  kind text not null default 'pick' check (kind in ('pick', 'text', 'number')),
  answers text[] check (answers is null or kind = 'pick'),
  asked smallint,
  primary key (entity_type_id, key)
);
alter table public.detail_answers enable row level security;
create policy "set answers are public" on public.detail_answers for select to anon, authenticated using (true);
revoke all on public.detail_answers from anon, authenticated;
grant select on public.detail_answers to anon, authenticated;

insert into public.detail_answers (entity_type_id, key, kind, answers, asked)
select t.id, v.key, v.kind, v.answers, v.asked from public.entity_types t join (values
  ('karting_track', 'setting', 'pick', array['Indoor', 'Outdoor', 'Both'], 1),
  ('karting_track', 'karts', 'pick', array['Electric', 'Petrol', 'Both'], 2),
  ('museum', 'museum_type', 'pick', array['Archaeology', 'Architecture', 'Art', 'Aviation', 'Cars', 'Design', 'Fashion', 'Historic house', 'History', 'Military', 'Modern art',
    'Music', 'Natural history', 'Open-air', 'Photography', 'Religion', 'Science', 'Ships', 'Sport', 'Street art', 'Transport', 'World cultures'], 1),
  ('festival', 'usual_month', 'pick', array['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], 1),
  ('festival', 'music', 'pick', array['Classical', 'Country', 'Electronic', 'Folk', 'Hip-hop', 'Indie', 'Jazz', 'Latin', 'Metal', 'Mixed', 'Pop', 'Rock', 'World'], 2),
  ('event', 'usual_month', 'pick', array['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], null),
  ('tennis_tournament', 'level', 'pick', array['Grand Slam', 'Finals', '1000', '500', '250'], 1),
  ('rail_journey', 'journey_type', 'pick', array['Everyday or panoramic', 'Luxury', 'Sleeper', 'Tourist'], 1),
  ('rail_journey', 'from', 'text', null, 2),
  ('rail_journey', 'to', 'text', null, 3),
  ('whs', 'category', 'pick', array['Cultural', 'Natural', 'Mixed'], null),
  ('stadium', 'capacity', 'number', null, 1),
  ('race_track', 'length_km', 'number', null, 1),
  ('climb', 'height_m', 'number', null, 1),
  ('mountain', 'height_m', 'number', null, 1),
  ('airport', 'iata', 'text', null, 1),
  ('car', 'make', 'pick', null, 1),
  ('lego_set', 'group', 'pick', null, 1),
  ('lego_set', 'set_number', 'text', null, 2),
  ('lego_set', 'year', 'number', null, 3)
) v(type, key, kind, answers, asked) on v.type = t.key;

/** Per kind or category, by its key: every detail with its answers, those asked first. */
create function public.set_answers() returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_object_agg(x.of, x.details), '{}') from (
    select t.key as of, jsonb_agg(jsonb_build_object('key', d.key, 'kind', d.kind, 'asked', d.asked is not null, 'answers', case when d.kind = 'pick' then to_jsonb(coalesce(d.answers,
        (select array_agg(c.name order by lower(c.name)) from public.category_types c where c.entity_type_id = d.entity_type_id and c.key = d.key))) end)
      order by d.asked nulls last, d.key) as details
    from public.detail_answers d join public.entity_types t on t.id = d.entity_type_id where t.merged_into_id is null group by 1) x
$$;
revoke all on function public.set_answers() from public;
grant execute on function public.set_answers() to anon, authenticated, service_role;

/**
 * What somebody fills in about the new thing they just added: only what is asked there, and nothing takes an answer off again. An answer that isn't in the list doesn't go on
 * the thing but to the back-end, as a suggestion. Of a thing that isn't their own new one nothing happens.
 */
create function public.my_thing_details(p_id bigint, p_details jsonb) returns void language plpgsql security definer set search_path to '' as $$
declare k text; v text; d record; v_all text[]; v_new jsonb := '{}'; v_off text[] := '{}';
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if jsonb_typeof(p_details) is distinct from 'object' or not (public.is_my_thing(p_id) or public.is_admin() and exists (
      select 1 from public.entities e where e.id = p_id and e.created_by = auth.uid())) then return; end if;
  for k, v in select key, trim(value) from jsonb_each_text(p_details) limit 6 loop
    continue when v is null or length(v) > 100;
    select a.* into d from public.detail_answers a where a.key = k and a.asked is not null and (a.entity_type_id = (select e.entity_type_id from public.entities e where e.id = p_id)
      or a.entity_type_id in (select l.category_id from public.list_members m join public.lists l on l.id = m.list_id where m.entity_id = p_id and l.owner_id is null)) limit 1;
    continue when d.key is null;
    if v = '' then v_off := v_off || k; continue;
    elsif d.kind = 'number' then
      if replace(v, ',', '.') ~ '^[0-9]{1,7}(\.[0-9]{1,3})?$' then v_new := v_new || jsonb_build_object(k, replace(v, ',', '.')::numeric); end if;
      continue;
    elsif d.kind = 'text' then v_new := v_new || jsonb_build_object(k, v); continue; end if;
    v_all := coalesce(d.answers, (select array_agg(c.name) from public.category_types c where c.entity_type_id = d.entity_type_id and c.key = k), '{}');
    if v = 'Both' and v = any (v_all) then v_new := v_new || jsonb_build_object(k, to_jsonb(array_remove(v_all, 'Both')));
    elsif exists (select 1 from unnest(v_all) x where lower(x) = lower(v)) then v_new := v_new || jsonb_build_object(k, (select x from unnest(v_all) x where lower(x) = lower(v) limit 1));
    else
      -- Not through suggest(), which only knows things that others can find. Too many for one day is no reason to lose the thing.
      insert into public.suggestions (user_id, entity_id, kind, value, field) select auth.uid(), p_id, 'fact', v, 'a.' || k
        where (select count(*) from public.suggestions g where g.user_id = auth.uid() and g.created_at > now() - interval '1 day') < 40
          and not exists (select 1 from public.suggestions g where g.user_id = auth.uid() and g.entity_id = p_id and g.field = 'a.' || k and g.value = v);
    end if;
  end loop;
  if v_new <> '{}' or v_off <> '{}' then update public.entities set attributes = (attributes || v_new) - v_off, updated_at = now() where id = p_id; end if;
end $$;
revoke all on function public.my_thing_details(bigint, jsonb) from public, anon;
grant execute on function public.my_thing_details(bigint, jsonb) to authenticated;

-- A track can be both, and is then in both parts. An answer of one word counts as before.
update public.category_facts f set many = true from public.entity_types t where t.id = f.entity_type_id and t.key = 'karting_track' and f.key = 'setting';
insert into public.category_facts (entity_type_id, key, position, own_name, follow_only, many)
  select id, 'karts', 2, '{} karting tracks', '{}', true from public.entity_types where key = 'karting_track' on conflict do nothing;
create or replace function public.list_facts_of() returns table (list_id bigint, entity_id bigint, entity_type_id integer, key text, name text) language sql stable as $$
  select m.list_id, m.entity_id, f.entity_type_id, f.key, a.name
  from public.category_facts f
  join public.catalogues c on c.entity_type_id = f.entity_type_id
  join public.lists l on l.catalogue_id = c.id
  join public.list_members m on m.list_id = l.id and not m.excluded
  join public.entities e on e.id = m.entity_id
  cross join lateral (
    select trim(e.attributes ->> f.key) as name where not f.many or jsonb_typeof(e.attributes -> f.key) <> 'array'
    union select trim(x) from jsonb_array_elements_text(case when f.many and jsonb_typeof(e.attributes -> f.key) = 'array' then e.attributes -> f.key else '[]' end) x) a
  where a.name <> ''
$$;

-- The answers are changed on the page of a category in the back-end, with its history and undo.
create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.put_in('public.category_fields(integer)', $q$where f.entity_type_id = t.id))
  from public.entity_types t$q$, $q$where f.entity_type_id = t.id),
    'answers', (select coalesce(jsonb_object_agg(d.key, d.answers), '{}') from public.detail_answers d where d.entity_type_id = t.id and d.answers is not null))
  from public.entity_types t$q$);
select pg_temp.put_in('public.write_category_fields(integer,jsonb)', $q$    else raise exception 'Unknown field %', k;$q$, $q$    elsif k = 'answers' then
      if exists (select 1 from jsonb_each(v) x where not exists (select 1 from public.detail_answers d where d.entity_type_id = p_id and d.key = x.key and d.answers is not null)) then raise exception 'Unknown detail'; end if;
      if exists (select 1 from jsonb_each(v) x where jsonb_array_length(x.value) not between 1 and 100
          or exists (select 1 from jsonb_array_elements_text(x.value) a where length(trim(a)) not between 1 and 60)
          or (select count(distinct lower(trim(a))) from jsonb_array_elements_text(x.value) a) < jsonb_array_length(x.value)) then
        raise exception 'Give each answer once, up to 60 letters'; end if;
      update public.detail_answers d set answers = array(select trim(a) from jsonb_array_elements_text(x.value) with ordinality q(a, o) order by o)
        from jsonb_each(v) x where d.entity_type_id = p_id and d.key = x.key;
    else raise exception 'Unknown field %', k;$q$);
select pg_temp.put_in('public.health_area(text)', $q$'my_add_missing'$q$, $q$'my_add_missing', 'my_thing_details'$q$);
