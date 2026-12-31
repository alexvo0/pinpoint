-- Lists in the back-end come in one answer with all they can be filtered by (Alex, 31 Dec 2026), and History can be searched.
-- admin_lists() stays for the version of the app that is live while this is applied; nothing asks it any more after that.
create or replace function public.admin_all_lists() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (
    with waits as (
      select w.list_id, count(distinct w.entity_id) as n from public.list_waiting w
      join public.list_members m on m.list_id = w.list_id and m.entity_id = w.entity_id and not m.excluded group by w.list_id
    ), browse as (
      select b.list_id, jsonb_agg(h.key order by h.position) as themes from public.list_browse_themes b join public.themes h on h.id = b.theme_id group by b.list_id
    ), follows as (select list_id, count(*) as n from public.list_follows group by list_id)
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id::text, 'name', l.name, 'type', t.key, 'under', coalesce(u.key, s.key, case when t.used_for <> 'things' then t.key end), 'icon', l.icon, 'hue', l.hue, 'live', l.visibility <> 'private', 'review', l.review_state,
        'by', coalesce(o.name, p.username), 'people', l.owner_id is not null, 'imported', c.last_synced_at is not null, 'themes', coalesce(browse.themes, '[]'),
        'things', coalesce(z.members, 0) - coalesce(waits.n, 0), 'followers', coalesce(follows.n, 0), 'made', l.created_at,
        'yours_first', l.yours_first, 'part_of', big.name, 'part_of_id', big.id::text, 'bigger', l.bigger, 'famous', l.famous, 'quiet', l.quiet, 'popular', l.featured is not null,
        'picked', l.picked, 'yearly', l.yearly, 'show_total', l.show_total, 'takes_missing', l.takes_missing, 'city', e.canonical_name)
      order by lower(l.name)), '[]')
    from public.lists l
    left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types t on t.id = c.entity_type_id
    left join public.entity_types s on s.id = t.shown_under_id left join public.entity_types u on u.id = l.category_id
    left join public.organisations o on o.id = l.maker_org_id left join public.profiles p on p.id = l.owner_id
    left join public.lists big on big.id = l.part_of_id left join public.entities e on e.id = l.city_id
    left join public.list_sizes z on z.list_id = l.id left join waits on waits.list_id = l.id left join browse on browse.list_id = l.id left join follows on follows.list_id = l.id
    where l.derived_from_entity_id is null and l.left_at is null and (l.owner_id is null or l.visibility <> 'private' or l.owner_id = auth.uid()));
end $$;
-- How many places on each of our lists have no spot. It reads every member of every list, 1.6 seconds live, so the page asks it apart.
create or replace function public.admin_no_place() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_object_agg(l.id::text, n.n), '{}') from public.lists l cross join lateral (
      select count(*) as n from public.list_members m join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id
      where m.list_id = l.id and not m.excluded and m.lat is null and e.lat is null and t.primitive = 'place' and t.key not in ('continent', 'country')
        and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)) n
    -- A list of films or cars has no places to look for.
    where n.n > 0 and l.derived_from_entity_id is null and l.left_at is null and l.owner_id is null and exists (select 1 from public.list_types ty
      join public.entity_types p on p.id = ty.entity_type_id and p.primitive = 'place' and p.key not in ('continent', 'country') where ty.list_id = l.id));
end $$;

-- History: by what was changed, and by words.
drop function public.admin_history(bigint, int);
create function public.admin_history(p_before bigint default null, p_limit int default 50, p_about text default null, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := '%' || replace(replace(public.f_unaccent(trim(p_q)), '%', ''), '_', '') || '%';
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', h.id::text, 'action', h.action, 'title', h.title, 'detail', h.detail,
      'entity', h.entity_id::text, 'list', h.list_id::text, 'draft', h.before ->> 'draft', 'at', h.created_at, 'undone', h.undone_at is not null, 'who', p.username) order by h.id desc), '[]')
    from (select * from public.catalogue_edits e where (p_before is null or e.id < p_before)
        and case p_about when 'lists' then e.list_id is not null or e.action in ('popular', 'start_lists', 'delete_draft') when 'categories' then e.action in ('edit_category', 'new_category', 'merge_category')
          when 'things' then e.list_id is null and e.action not in ('popular', 'start_lists', 'delete_draft', 'edit_category', 'new_category', 'merge_category') else true end
        and (q is null or public.f_unaccent(e.title) like q or public.f_unaccent(e.detail) like q)
      order by e.id desc limit least(p_limit, 200)) h
    left join public.profiles p on p.id = h.actor);
end $$;

-- The page of a list shows its own icon.
do $$ declare was text := pg_get_functiondef('public.admin_list(bigint, text, text, int, int)'::regprocedure); is_now text; begin
  is_now := replace(was, '''yours_first'', l.yours_first', '''icon'', l.icon, ''hue'', l.hue, ''yours_first'', l.yours_first');
  if is_now = was then raise exception 'admin_list() looks different now'; end if;
  execute is_now;
end $$;

-- What To review has to know of each waiting list beside its counts: its themes to filter by, and what says whether it can go live
-- together with others (the rules of its check, the bigger list it needs first, a category we don't have).
create or replace function public.admin_draft_ready() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_object_agg(d.id::text, jsonb_build_object('themes', coalesce(th.keys, '[]'), 'check', public.draft_check(d), 'credit', d.about -> 'credit', 'source', d.source,
      'part_of', d.about ->> 'part_of', 'part_live', exists (select 1 from public.lists b where b.slug = d.about ->> 'part_of' and public.can_have_parts(b)),
      'after', (select x.id::text from public.list_drafts x where public.slugify(x.name) = d.about ->> 'part_of' and x.status in ('waiting', 'going') and x.kind = 'new' limit 1),
      'new_category', d.answers -> 'under' ? 'name' or (d.answers ->> 'category' is null and not exists (select 1 from public.entity_types where key = d.about -> 'category' ->> 'key')))), '{}')
    from public.list_drafts d
    left join lateral (select c.id, c.shown_under_id from public.entity_types c
      where c.key = coalesce(d.answers -> 'under' ->> 'key', d.about ->> 'under', d.answers ->> 'category', d.about -> 'category' ->> 'key') offset 0) c on true
    left join lateral (select jsonb_agg(t.key order by t.key) as keys from public.entity_type_themes et join public.themes t on t.id = et.theme_id
      where et.entity_type_id = coalesce(c.shown_under_id, c.id)) th on true
    where d.status not in ('live', 'removed'));
end $$;

do $$ declare f text; begin
  foreach f in array array['admin_all_lists()', 'admin_no_place()', 'admin_draft_ready()', 'admin_history(bigint, int, text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
