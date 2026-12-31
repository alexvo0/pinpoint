-- A new list can say which city it is about ("Top museums in Paris", 31 Dec 2026), so it stands on top of Nearby there and
-- behind the "Top" pill once somebody chose that city. Until now only the eight lists of a migration had one.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

create function public.draft_city(c jsonb) returns bigint language sql stable set search_path = '' as $$
  select public.resolve_entity(e.id) from public.entities e join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
  where e.source = 'wikidata' and e.natural_key = c ->> 'city'
$$;
revoke all on function public.draft_city(jsonb) from public, anon, authenticated;

select pg_temp.put_in('public.draft_apply_check(public.list_drafts)', $q$update public.lists set part_of_id = v_big,$q$, $q$update public.lists set city_id = coalesce(public.draft_city(c), city_id), part_of_id = v_big,$q$);

-- Lists that went live before this was there.
update public.lists l set city_id = public.draft_city(d.about -> 'check') from public.list_drafts d
where d.list_id = l.id and d.kind = 'new' and d.status = 'live' and d.about -> 'check' ? 'city' and l.city_id is null;
