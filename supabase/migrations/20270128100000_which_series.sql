-- A race says which series it is in (Alex, 30 Dec 2026: "the event should also be recognised as being World Tour"): the short lists
-- it is on say it, so nobody keeps it up to date twice.
set local lock_timeout = '8s';

alter table public.lists add column said_as text, add column short_name text,
  add constraint lists_said_as_short check (length(said_as) between 1 and 30),
  add constraint lists_short_name_short check (length(short_name) between 1 and 40);
comment on column public.lists.said_as is 'For a part of a bigger list: what a thing on it says of itself ("Monument"), on its page and in the rows of lists. Empty: nothing.';
comment on column public.lists.short_name is 'For a part of a bigger list: its name on the page of that one ("Monuments", for Cycling monuments). Empty: its own name.';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.put_in('public.explore_lists()', $q$'famous', nullif(l.famous, false),$q$, $q$'famous', nullif(l.famous, false), 'said', l.said_as, 'short', l.short_name,$q$);
select pg_temp.put_in('public.admin_list(bigint,text,text,integer,integer)', $q$'bigger', l.bigger,$q$, $q$'bigger', l.bigger, 'said_as', l.said_as, 'short_name', l.short_name,$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$'bigger', 'quiet'$q$, $q$'bigger', 'said_as', 'short_name', 'quiet'$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$    quiet = case when$q$, $q$    said_as = case when v_changed ? 'said_as' then left(nullif(trim(v_changed ->> 'said_as'), ''), 30) else said_as end,
    short_name = case when v_changed ? 'short_name' then left(nullif(trim(v_changed ->> 'short_name'), ''), 40) else short_name end,
    quiet = case when$q$);
-- A new list brings both along with its check.
select pg_temp.put_in('public.draft_apply_check(public.list_drafts)', $q$    picked = case when c ? 'picked_by'$q$, $q$    said_as = coalesce(left(nullif(trim(c ->> 'said_as'), ''), 30), said_as), short_name = coalesce(left(nullif(trim(c ->> 'short_name'), ''), 40), short_name),
    picked = case when c ? 'picked_by'$q$);

-- Everything that says something, in one answer for everybody (a few hundred things), so no page asks for it by itself.
-- lists: number, what it says, how many are on it; the shortest first. things: per thing the numbers of those lists.
create function public.said_on_things() returns jsonb
language sql stable set search_path = '' as $$
  with l as (select l.id, l.said_as, coalesce(z.members, 0) as n from public.lists l left join public.list_sizes z on z.list_id = l.id
      where l.said_as is not null and l.part_of_id is not null and l.is_official and l.visibility = 'public'),
    m as (select m.entity_id, jsonb_agg(l.id) as on_lists from l join public.list_members m on m.list_id = l.id where not m.excluded group by m.entity_id)
  select jsonb_build_object('lists', coalesce((select jsonb_agg(jsonb_build_array(l.id, l.said_as, l.n) order by l.n, l.id) from l), '[]'),
    'things', coalesce((select jsonb_object_agg(m.entity_id, m.on_lists) from m), '{}'))
$$;
revoke all on function public.said_on_things() from public;
grant execute on function public.said_on_things() to anon, authenticated, service_role;
select pg_temp.put_in('public.health_area(text)', $q$'my_add_missing'$q$, $q$'my_add_missing', 'said_on_things'$q$);

-- What each series is called. By name, because some still wait to go live. Spring classics is somebody's choice, no series.
create temp table series (name text, said text, short text) on commit drop;
insert into series values
  ('Cycling monuments', 'Monument', 'Monuments'), ('Grand Tours', 'Grand Tour', null), ('UCI WorldTour', 'WorldTour', 'WorldTour'), ('UCI Women’s WorldTour', 'Women’s WorldTour', 'Women’s WorldTour'),
  ('Cyclocross World Cup', 'World Cup', 'World Cup'), ('Superprestige', 'Superprestige', null), ('X2O Trofee', 'X2O Trofee', null), ('HG Cross', 'HG Cross', null),
  ('World Marathon Majors', 'World Marathon Major', 'Marathon Majors'), ('SuperHalfs', 'SuperHalf', null), ('European Marathon Classics', 'Marathon Classic', 'Marathon Classics'), ('World Trail Majors', 'Trail Major', 'Trail Majors'),
  ('Ironman', 'Ironman', null), ('Ironman 70.3', 'Ironman 70.3', null), ('Challenge', 'Challenge', null), ('Grand Slams', 'Grand Slam', null),
  ('Monument Sportives', 'Monument', 'Monuments'), ('Oceans Seven', 'Oceans Seven', null), ('Worldloppet', 'Worldloppet', null);
update public.lists l set said_as = s.said, short_name = s.short from series s where l.name = s.name and l.is_official and l.owner_id is null and l.part_of_id is not null;
update public.list_drafts d set about = jsonb_set(d.about, '{check}', (d.about -> 'check') || jsonb_strip_nulls(jsonb_build_object('said_as', s.said, 'short_name', s.short)))
  from series s where d.name = s.name and d.status = 'waiting' and jsonb_typeof(d.about -> 'check') = 'object';
