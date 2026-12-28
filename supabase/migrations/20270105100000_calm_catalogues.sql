-- What Alex said about catalogues, 28 Dec 2026: following one never asks for a part, and a part nobody can keep track of
-- (Pop, 3,345 artists) can't be followed by itself. It still filters.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. One tap follows the whole catalogue, however long it is.
select pg_temp.put_in('public.list_follow_mode(bigint)', 'when z.members <= 4000 then', 'when z.members <= 4000 or l.yours_first then');

-- 2. A type of a catalogue can be followed up to a hundred things, as with a total, unless category_facts names it itself
-- (indoor karting). Not where most are known by name only: "Schlager artists" has 70 here and thousands elsewhere.
create function public.can_track_type(p_catalogue boolean, p_kind bigint, p_named boolean, p_members integer) returns boolean
language sql stable set search_path = '' as $$
  select not p_catalogue or p_named or p_members <= 100 and not exists (
    select 1 from public.name_counts n join public.entity_types t on t.key = n.kind where t.id = p_kind)
$$;
revoke all on function public.can_track_type(boolean, bigint, boolean, integer) from public;
grant execute on function public.can_track_type(boolean, bigint, boolean, integer) to anon, authenticated;

select pg_temp.put_in('public.list_type_parts(bigint)', 'where l.id = p_list and',
  'where l.id = p_list and public.can_track_type(l.yours_first, t.entity_type_id, f.follow_only is not null, n.members) and');
select pg_temp.put_in('public.explore_lists()', 'and public.list_follow_mode(l.id) <> ''whole'') order by n.members desc, t.id)',
  'and public.list_follow_mode(l.id) <> ''whole'' and public.can_track_type(l.yours_first, t.entity_type_id, f.follow_only is not null, n.members)) order by n.members desc, t.id)');
