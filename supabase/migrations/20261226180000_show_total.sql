-- When a count shows a total ("58 of 197", with a ring) and when only the number (Alex, 25 Dec 2026). By itself a total shows
-- up to 100 things, for a whole list and for a part alike (src/lib/total.ts). A list can say otherwise, and so can a person.
alter table public.lists add column show_total boolean;
comment on column public.lists.show_total is 'Whether counts of this list and its parts show a total. Empty: up to 100 things.';
alter table public.user_list_settings add column show_total boolean;
comment on column public.user_list_settings.show_total is 'What this person chose under Following, for the list and its parts. Empty: what the list does.';

-- What Alex approved for our own lists, where it differs from the line of 100.
update public.lists set show_total = true
  where owner_id is null and slug in ('countries-of-the-world', 'capital-cities', 'unesco-world-heritage-sites');
update public.lists set show_total = false
  where owner_id is null and slug in ('formula-1-circuits', 'musicals', 'plane-types', 'cycling-climbs', 'music-festivals');

create function pg_temp.put_total(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $do$ begin
  -- The back-end.
  perform pg_temp.put_total('public.admin_save_list(bigint,jsonb)', '''themes'', ''follow_mode''', '''themes'', ''show_total'', ''follow_mode''');
  perform pg_temp.put_total('public.admin_save_list(bigint,jsonb)', '    maker_org_id = case', '    show_total = case when v_changed ? ''show_total'' then (v_changed ->> ''show_total'')::boolean else show_total end,
    maker_org_id = case');
  perform pg_temp.put_total('public.admin_list(bigint,text,text,int,int)', '''follow_mode'', l.follow_mode,', '''follow_mode'', l.follow_mode, ''show_total'', l.show_total,');

  -- Somebody's own list. Like its icon it says nothing about what is on the list, so an approved list stays approved.
  perform pg_temp.put_total('public.my_save_list(bigint,jsonb)', '''icon'', ''hue'')) then', '''icon'', ''hue'', ''show_total'')) then');
  perform pg_temp.put_total('public.my_save_list(bigint,jsonb)', '''hue'', l.hue);', '''hue'', l.hue, ''show_total'', l.show_total);');
  perform pg_temp.put_total('public.my_save_list(bigint,jsonb)', '    icon = case', '    show_total = case when v_new ? ''show_total'' then (v_new ->> ''show_total'')::boolean else show_total end,
    icon = case');
  perform pg_temp.put_total('public.my_save_list(bigint,jsonb)', '{visibility,icon,hue}', '{visibility,icon,hue,show_total}');
  perform pg_temp.put_total('public.my_own_list(bigint,text,int,int)', '''hue'', l.hue,', '''hue'', l.hue, ''show_total'', l.show_total,');
  perform pg_temp.put_total('public.leave_behind(public.lists)', 'order_locked, icon, hue, left_at)', 'order_locked, icon, hue, show_total, left_at)');
  perform pg_temp.put_total('public.leave_behind(public.lists)', 'l.icon, l.hue, now())', 'l.icon, l.hue, l.show_total, now())');

  -- Explore and search read all lists from one answer.
  perform pg_temp.put_total('public.explore_lists()', '''hue'', l.hue, ''official''', '''hue'', l.hue, ''show_total'', l.show_total, ''official''');

  -- A profile shows it as its owner chose; made: they made the list themselves.
  perform pg_temp.put_total('public.profile_page(text)', 's.pin_position, f.whole,', 's.pin_position, f.whole, coalesce(s.show_total, l.show_total) as show_total, l.owner_id is not distinct from who.id as made,');
  perform pg_temp.put_total('public.profile_page(text)', '''pin'', sh.pin_position,', '''pin'', sh.pin_position, ''show_total'', sh.show_total, ''made'', sh.made,');
end $do$;
drop function pg_temp.put_total(regprocedure, text, text);
