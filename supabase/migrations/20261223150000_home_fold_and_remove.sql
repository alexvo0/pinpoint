-- Home (Alex, 23 Dec 2026): a list can be folded so that its parts are hidden, and a part can be swiped away.
set lock_timeout = '8s';

alter table public.user_list_settings add column parts_folded boolean not null default false;
comment on column public.user_list_settings.parts_folded is 'On Home the parts below this list are folded away.';

-- Taking a part off no longer brings in the next one: it keeps its place among the three, unseen. And a part put back
-- after taking it off, or added while it is among the three anyway, doesn't make room for a fourth.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $do$ begin
  perform pg_temp.patch('public.my_list_lines(bigint[])',
    'where not exists (select 1 from choice c where c.list_id = a.list_id and c.part_id = a.place_id)
      and not exists (select 1 from cand b', 'where not exists (select 1 from cand b');
  perform pg_temp.patch('public.my_list_lines(bigint[])',
    'select a.list_id, a.place_id from auto a where a.nr <= 3',
    'select a.list_id, a.place_id from auto a where a.nr <= 3
      and not exists (select 1 from choice c where c.list_id = a.list_id and c.part_id = a.place_id and not c.shown)');
  -- What followers chose about parts moves along when a maker takes a list back.
  perform pg_temp.patch('public.leave_behind(public.lists)',
    'update public.list_tick_exceptions set list_id = v_new',
    'update public.list_part_choices set list_id = v_new where list_id = l.id and user_id <> l.owner_id;
  update public.list_tick_exceptions set list_id = v_new');
end $do$;
drop function pg_temp.patch(regprocedure, text, text);
