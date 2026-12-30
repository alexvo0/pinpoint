-- The rules for content in the back-end (Alex, 30 Dec 2026): what each new list was checked on, and which lists have no catalogue yet.
set local lock_timeout = '8s';

alter table public.lists add column bigger text,
  add constraint lists_bigger_short check (length(bigger) between 1 and 60 and (bigger is null or part_of_id is null));
comment on column public.lists.bigger is 'For a list that is part of nothing: the catalogue we would have to make for it ("Landmarks"), or "none" when nobody would log a bigger set. Empty: not decided.';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.put_in('public.admin_list(bigint,text,text,integer,integer)', $q$'famous', l.famous,$q$, $q$'famous', l.famous, 'bigger', l.bigger,$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$'part_of_id', 'famous')) then$q$, $q$'part_of_id', 'famous', 'bigger')) then$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$    famous = case when v_changed ? 'famous'$q$, $q$    -- A list that is part of another needs no catalogue any more.
    bigger = case when (case when v_changed ? 'part_of_id' then v_changed ->> 'part_of_id' else l.part_of_id::text end) is not null then null
      when v_changed ? 'bigger' then left(nullif(trim(v_changed ->> 'bigger'), ''), 60) else bigger end,
    famous = case when v_changed ? 'famous'$q$);

-- ── What a new list was checked on ───────────────────────────────────────
-- Comes with the file (about.check), and what an admin changes on the page stands in answers.check. Null when it came without.
create function public.draft_check(d public.list_drafts) returns jsonb
language sql stable set search_path = '' as $$
  select case when d.about ? 'check' or d.answers ? 'check' then
    coalesce(d.about -> 'check', '{}') || jsonb_build_object('part_of', (select b.id::text from public.lists b where b.slug = d.about -> 'check' ->> 'part_of' and b.is_official and b.part_of_id is null))
      || coalesce(d.answers -> 'check', '{}') end
$$;
revoke all on function public.draft_check(public.list_drafts) from public, anon, authenticated;

select pg_temp.put_in('public.admin_draft(bigint)', $q$'score', d.about ->> 'score',$q$, $q$'score', d.about ->> 'score', 'check', public.draft_check(d), 'credit', d.about -> 'credit',
    'could_be_in', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id::text, 'name', b.name) order by b.name), '[]') from public.lists b
      where b.is_official and b.visibility = 'public' and b.derived_from_entity_id is null and b.part_of_id is null and b.id is distinct from d.list_id),$q$);
select pg_temp.put_in('public.admin_draft_save(bigint,jsonb)', $q$array['name', 'category', 'questions']$q$, $q$array['name', 'category', 'questions', 'check']$q$);
select pg_temp.put_in('public.admin_draft_save(bigint,jsonb)', $q$  for k, v in select key, value from jsonb_each(coalesce(p_fields -> 'questions', '{}')) loop$q$, $q$  if p_fields ? 'check' then
    if jsonb_typeof(p_fields -> 'check') <> 'object' or exists (select 1 from jsonb_object_keys(p_fields -> 'check') c where c not in ('part_of', 'bigger', 'famous'))
      or length(p_fields -> 'check' ->> 'bigger') > 60 then raise exception 'Unknown answer'; end if;
    if p_fields -> 'check' ->> 'part_of' is not null and not exists (select 1 from public.lists b
        where b.id = (p_fields -> 'check' ->> 'part_of')::bigint and b.is_official and b.part_of_id is null and b.id is distinct from d.list_id) then raise exception 'Pick another list'; end if;
    update public.list_drafts set answers = answers || jsonb_build_object('check', coalesce(answers -> 'check', '{}') || (p_fields -> 'check')) where id = p_id;
  end if;
  for k, v in select key, value from jsonb_each(coalesce(p_fields -> 'questions', '{}')) loop$q$);

-- Going live fills in on the list what the card said. Only the first time: after that the page of the list counts.
create function public.draft_apply_check(d public.list_drafts) returns void
language plpgsql security definer set search_path = '' as $$
declare c jsonb := public.draft_check(d); v_big bigint;
begin
  if c is null or d.kind <> 'new' or d.edit_id is not null or d.list_id is null then return; end if;
  select b.id into v_big from public.lists b where b.id = (c ->> 'part_of')::bigint and b.is_official and b.part_of_id is null and b.id <> d.list_id
    and not exists (select 1 from public.lists i where i.part_of_id = d.list_id);
  update public.lists set part_of_id = v_big, famous = v_big is not null and coalesce((c ->> 'famous')::boolean, false),
    bigger = case when v_big is null then left(nullif(trim(c ->> 'bigger'), ''), 60) end,
    picked = case when c ? 'picked_by' then c ->> 'picked_by' is not null else picked end,
    takes_missing = coalesce((c ->> 'missing')::boolean, takes_missing)
  where id = d.list_id;
  if v_big is not null then perform public.fill_bigger(d.list_id); end if;
end $$;
revoke all on function public.draft_apply_check(public.list_drafts) from public, anon, authenticated;
select pg_temp.put_in('public.admin_draft_step(bigint,integer)', $q$      -- Pairs nobody decided on go to the table with doubles$q$, $q$      perform public.draft_apply_check(d);
      -- Pairs nobody decided on go to the table with doubles$q$);

-- ── Lists without a catalogue ────────────────────────────────────────────
-- Ours that are live and part of nothing, with nothing standing in them. `match`: a catalogue we have of the same kind and category (a list of football grounds goes in Football venues, never in Theatres).
create function public.admin_no_catalogue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.id::text, 'name', x.name, 'type', x.type_key, 'icon', x.icon, 'hue', x.hue, 'things', x.things, 'bigger', x.bigger,
      'match', x.match) order by lower(x.name)), '[]')
    from (select l.id, l.name, l.icon, l.hue, l.bigger, l.city_id, t.key as type_key, coalesce(z.members, 0) as things,
        (select jsonb_build_object('id', b.id::text, 'name', b.name) from public.lists b join public.catalogues k on k.id = b.catalogue_id
          where k.entity_type_id = c.entity_type_id and coalesce(b.category_id, k.entity_type_id) = coalesce(l.category_id, c.entity_type_id) and b.yours_first and b.is_official and b.visibility = 'public' and b.part_of_id is null and b.id <> l.id order by b.id limit 1) as match
      from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
      left join public.list_sizes z on z.list_id = l.id
      where l.is_official and l.visibility = 'public' and l.owner_id is null and l.derived_from_entity_id is null and l.part_of_id is null and not l.yours_first
        and not exists (select 1 from public.lists i where i.part_of_id = l.id)) x
    -- The best of one city is a pill of the big list already.
    where x.city_id is null or x.match is null);
end $$;
revoke all on function public.admin_no_catalogue() from public, anon;
grant execute on function public.admin_no_catalogue() to authenticated;

-- What we know of the lists that are live. Left open: The Modern Season, Endurance races and Football stadiums.
update public.lists l set bigger = x.bigger
from (values ('Landmarks', array['stirling-prize-buildings', 'eu-architecture-prize-winners', 'european-heritage-label-sites', 'new-7-wonders-of-nature', 'wonders-of-the-world',
    'top-attractions-in-amsterdam', 'top-attractions-in-brussels', 'top-attractions-in-cape-town', 'top-attractions-in-london']),
  ('Restaurants', array['the-world-s-50-best-restaurants', 'michelin-three-star-restaurants']),
  ('none', array['countries-of-the-world', 'continents', 'unesco-world-heritage-sites', 'ski-resorts', 'plane-types', 'lego-sets', 'horse-racecourses', 'rugby-venues', 'music-festivals',
    'great-rail-journeys', 'long-distance-walks', 'cycling-climbs'])) x(bigger, slugs)
where l.slug = any(x.slugs) and l.is_official and l.part_of_id is null and l.bigger is null;
