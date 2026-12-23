-- Search that forgives typing mistakes, and logs and ticks that are saved in one step.

-- Loads pg_trgm in this session: its settings are unknown before that, and only a superuser may put an unknown one on a function.
select extensions.similarity('a', 'b');

-- Things whose name or other name looks like what was typed. The app asks this only when the exact search found nothing.
-- Definer for the same reason as search_candidates(): the row rule on entities keeps this operator from using the index.
-- The bar is on words, so "stelvo" finds "Alfa Romeo Stelvio" as well; whole names that look alike come first.
create function public.search_close_candidates(p_q text) returns table (id bigint, score real)
language sql stable security definer rows 50 set search_path = ''
set pg_trgm.word_similarity_threshold = 0.45 as $$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  hit as (
    (select e.id, public.f_unaccent(e.canonical_name) as name from public.entities e
     where length(trim(p_q)) >= 4 and e.status = 'active'
       and public.f_unaccent(e.canonical_name) operator(extensions.%>) (select s from q)
     limit 2000)
    union all
    (select e.id, public.f_unaccent(a.alias) from public.entity_aliases a join public.entities e on e.id = a.entity_id and e.status = 'active'
     where length(trim(p_q)) >= 4 and public.f_unaccent(a.alias) operator(extensions.%>) (select s from q)
     limit 500)
  )
  select h.id, max(extensions.strict_word_similarity(q.s, h.name) + 0.5 * extensions.similarity(q.s, h.name))::real
  from hit h, q
  where not exists (select 1 from public.entity_merges m where m.merged_id = h.id and m.unmerged_at is null)
  group by h.id
  order by 2 desc, h.id limit 60
$$;
revoke all on function public.search_close_candidates(text) from public;
grant execute on function public.search_close_candidates(text) to anon, authenticated;

-- The things that come close, best first, in the shape of search_things(). What is much further off than the best stays out.
create function public.search_close(p_q text, p_category text default null, p_limit int default 8) returns jsonb
language sql stable set search_path = '' as $$
  with typed as (
    select e.id, e.canonical_name, e.slug, t.key as type_key, coalesce(t2.key, t.key) as shown_key, c.score, max(c.score) over () as best
    from public.search_close_candidates(p_q) c
    join public.entities e on e.id = c.id
    join public.entity_types t on t.id = e.entity_type_id
    left join public.entity_types t2 on t2.id = t.shown_under_id
    where p_category is null or coalesce(t2.key, t.key) = p_category
  ),
  top as (select * from typed where score >= 0.75 * best order by score desc, length(canonical_name), id limit least(greatest(p_limit, 1), 40)),
  r as materialized (select entity_id from public.my_reached_entities())
  select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'slug', slug, 'type', type_key, 'category', shown_key,
    'done', exists (select 1 from r where r.entity_id = top.id),
    'country', (select case when jsonb_array_length(tc) = 1 then tc -> 0 ->> 'code' end from public.thing_countries(top.id) tc)
    ) order by score desc, length(canonical_name), id), '[]')
  from top
$$;
revoke all on function public.search_close(text, text, int) from public;
grant execute on function public.search_close(text, text, int) to anon, authenticated;

-- The same for the names of lists: a few hundred, so no index is needed.
create function public.search_close_lists(p_q text, p_limit int default 4) returns setof bigint
language sql stable set search_path = '' as $$
  select l.id from public.lists l
  cross join lateral (select extensions.strict_word_similarity(public.f_unaccent(trim(p_q)), public.f_unaccent(l.name)) as score) s
  where length(trim(p_q)) >= 4 and s.score >= 0.5 and l.derived_from_entity_id is null
    and (l.is_official or l.owner_id is not null and l.visibility = 'public' and l.review_state <> 'declined' or l.owner_id = (select auth.uid()))
  order by s.score desc, l.is_official desc, length(l.name), l.id
  limit least(greatest(p_limit, 1), 20)
$$;
revoke all on function public.search_close_lists(text, int) from public;
grant execute on function public.search_close_lists(text, int) to anon, authenticated;

-- A tick: a log without a date. Off removes only bare ticks; a log with details stays and says so.
-- One tap at a time per person and thing, so tapping twice never makes two logs.
create function public.my_tick(p_entity bigint, p_on boolean) returns text
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_entity, 0));
  if p_on then
    insert into public.logs (user_id, entity_id, status, visibility)
      select me, p_entity, 'logged', 'friends'
      where not exists (select 1 from public.logs where user_id = me and entity_id = p_entity and status = 'logged');
    return 'ok';
  end if;
  if exists (
    select 1 from public.logs l where l.user_id = me and l.entity_id = p_entity and l.status = 'logged'
      and (l.occurred_on is not null or l.rating is not null or coalesce(l.note, '') <> '' or l.mode <> 'default' or l.fields <> '{}'
        or exists (select 1 from public.log_companions c where c.log_id = l.id)
        or exists (select 1 from public.log_photos p where p.log_id = l.id))) then
    return 'has-details';
  end if;
  delete from public.logs where user_id = me and entity_id = p_entity and status = 'logged';
  return 'ok';
end $$;
revoke all on function public.my_tick(bigint, boolean) from public, anon;
grant execute on function public.my_tick(bigint, boolean) to authenticated;

-- Saves a log with who was there, all of it or nothing, and says which lists you follow moved.
-- With "log" it is an edit of exactly that log and every field is written as sent. Without: things you do once keep one
-- log and repeatable ones get a new one per visit; an existing log only gets what was filled in, so nothing older is wiped.
-- The app cleans the values first (src/app/actions.ts).
create function public.my_save_log(p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid(); v_thing bigint := (p ->> 'entity')::bigint; v_log bigint := (p ->> 'log')::bigint;
  v_status public.log_status := (p ->> 'status')::public.log_status;
  v_on date := (p ->> 'on')::date; v_prec public.date_precision := coalesce(p ->> 'precision', 'unknown')::public.date_precision;
  v_rating smallint := (p ->> 'rating')::smallint; v_note text := nullif(p ->> 'note', '');
  v_seen public.log_visibility := (p ->> 'visibility')::public.log_visibility;
  v_mode public.log_mode := coalesce(p ->> 'mode', 'default')::public.log_mode;
  v_fields jsonb := coalesce(p -> 'fields', '{}'); v_with jsonb := coalesce(p -> 'with', '[]');
  v_once boolean; v_wish bigint; v_before jsonb; v_moved jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || v_thing, 0));
  select coalesce(jsonb_object_agg(f.list_id, f.done), '{}') into v_before from public.my_followed_progress() f;

  if v_log is not null then
    update public.logs set status = v_status, occurred_on = v_on, occurred_precision = v_prec, rating = v_rating, note = v_note,
        visibility = v_seen, mode = v_mode, fields = v_fields, updated_at = now()
      where id = v_log and user_id = me and entity_id = v_thing;
    if not found then return jsonb_build_object('error', 'gone'); end if;
    delete from public.log_companions where log_id = v_log;
  else
    if v_status = 'wishlisted' and exists (select 1 from public.logs where user_id = me and entity_id = v_thing and status = 'logged') then
      return jsonb_build_object('error', 'logged');
    end if;
    select not t.repeatable into v_once from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.id = v_thing;
    select l.id into v_wish from public.logs l where l.user_id = me and l.entity_id = v_thing and l.status = 'wishlisted' limit 1;
    select l.id into v_log from public.logs l
      where v_status = 'logged' and l.user_id = me and l.entity_id = v_thing and l.status = 'logged'
        and (v_once or l.occurred_on is null and l.rating is null and coalesce(l.note, '') = '' and l.fields = '{}')
      order by l.created_at, l.id limit 1;
    v_log := coalesce(v_log, v_wish);
    if v_log is not null then
      update public.logs set status = v_status, visibility = v_seen, fields = fields || v_fields, updated_at = now(),
          occurred_on = coalesce(v_on, occurred_on), occurred_precision = case when v_on is null then occurred_precision else v_prec end,
          rating = coalesce(v_rating, rating), note = coalesce(v_note, note), mode = case when v_mode = 'default' then mode else v_mode end
        where id = v_log;
    else
      insert into public.logs (user_id, entity_id, status, occurred_on, occurred_precision, rating, note, visibility, mode, fields)
        values (me, v_thing, v_status, v_on, v_prec, v_rating, v_note, v_seen, v_mode, v_fields) returning id into v_log;
    end if;
    -- A wish that became a visit is done with.
    if v_status = 'logged' and v_wish <> v_log then delete from public.logs where id = v_wish; end if;
    if v_with <> '[]' then delete from public.log_companions where log_id = v_log; end if;
  end if;
  insert into public.log_companions (log_id, companion_name)
    select v_log, x.name from jsonb_array_elements_text(v_with) with ordinality x(name, nr) order by x.nr;

  select coalesce(jsonb_agg(jsonb_build_object('listId', l.id::text, 'slug', l.slug, 'name', l.name, 'done', f.done, 'total', f.total)
      order by f.done >= f.total desc, l.name), '[]') into v_moved
    from public.my_followed_progress() f join public.lists l on l.id = f.list_id
    where f.done > coalesce((v_before ->> f.list_id::text)::int, 0);
  return jsonb_build_object('id', v_log::text, 'moved', v_moved);
end $$;
revoke all on function public.my_save_log(jsonb) from public, anon;
grant execute on function public.my_save_log(jsonb) to authenticated;
