-- Popular in Explore: well-known lists in an order the back-end sets, until people follow lists themselves (Alex, 29 Dec 2026).
-- Which list stands where with ten followers or more is worked out in the app (popularOrder() in src/lib/popular.ts).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.lists add column featured smallint check (featured > 0);
comment on column public.lists.featured is 'Its place under Popular in Explore, chosen in the back-end. Empty: not chosen.';

-- A first order, one per theme. Only the back-end changes it from here on.
update public.lists l set featured = x.place
from unnest(array['wonders-of-the-world', 'best-picture-winners', 'the-world-s-50-best-restaurants', 'formula-1-circuits', 'musicals', 'booker-prize-winners', 'music-festivals', 'lego-sets', 'cars'])
  with ordinality x(slug, place)
where l.slug = x.slug and l.is_official and l.owner_id is null;

select pg_temp.put_in('public.explore_lists()', $a$'words', l.words,$a$, $a$'words', l.words, 'featured', case when l.is_official then l.featured end,$a$);

-- Every list of ours that can stand under Popular, the chosen ones first and in order.
create function public.admin_popular() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'type', t.key, 'icon', l.icon, 'hue', l.hue, 'on', l.featured is not null,
      'themes', (select coalesce(jsonb_agg(h.name order by h.position), '[]') from public.list_browse_themes b join public.themes h on h.id = b.theme_id where b.list_id = l.id))
      order by l.featured nulls last, l.name, l.id), '[]')
    from public.lists l left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types t on t.id = c.entity_type_id
    where l.is_official and l.visibility = 'public' and l.derived_from_entity_id is null and l.city_id is null);
end $$;

-- The whole order at once, and what it was before for undo.
create function public.write_popular(p_ids bigint[]) returns void language sql security definer set search_path = '' as $$
  update public.lists l set featured = x.place
  from (select y.id, array_position(p_ids, y.id) as place from public.lists y where y.featured is not null or y.id = any (p_ids)) x
  where l.id = x.id and l.featured is distinct from x.place;
$$;

create function public.admin_save_popular(p_ids bigint[]) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_edit bigint;
begin
  perform public.require_admin();
  -- Two people saving at once wait for each other.
  perform pg_advisory_xact_lock(hashtext('popular'));
  p_ids := coalesce(p_ids, '{}');
  if cardinality(p_ids) > 30 then raise exception 'Thirty lists at most'; end if;
  if array_position(p_ids, null) is not null or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.lists l
       where l.id = x and l.is_official and l.derived_from_entity_id is null and l.city_id is null and (l.visibility = 'public' or l.featured is not null))) then
    raise exception 'Pick lists of ours that are live';
  end if;
  select coalesce(jsonb_agg(id order by featured), '[]') into v_old from public.lists where featured is not null;
  if v_old = to_jsonb(p_ids) then return null; end if;
  perform public.write_popular(p_ids);
  v_edit := public.note_edit('popular', null, null, 'Popular in Explore',
    (select string_agg(l.name, ', ' order by l.featured) from public.lists l where l.featured is not null), jsonb_build_object('ids', v_old));
  return v_edit;
end $$;

select pg_temp.put_in('public.admin_undo(bigint)', $a$when h.action = 'take_down' then n.list_id$a$, $a$when h.action = 'popular' then n.action = 'popular'
        when h.action = 'take_down' then n.list_id$a$);
select pg_temp.put_in('public.admin_undo(bigint)', $a$elsif h.action = 'keep_both' then$a$, $a$elsif h.action = 'popular' then
    perform public.write_popular(array(select x::bigint from jsonb_array_elements_text(b -> 'ids') with ordinality y(x, n) order by n));
  elsif h.action = 'keep_both' then$a$);

revoke execute on function public.write_popular(bigint[]), public.admin_popular(), public.admin_save_popular(bigint[]) from public, anon, authenticated;
grant execute on function public.admin_popular(), public.admin_save_popular(bigint[]) to authenticated;
