-- "Last logged" goes by when somebody ticked a thing, not by when they were there. A second order, 'visited', goes by the date they
-- filled in: the newest first, then what they logged without a date, then what is ticked through another log, then the rest by name;
-- what they unticked on this list stands among the rest
-- (Alex, 28 Dec 2026: McDonald's). Both functions also say whether there is any date (dated), because without one the order isn't offered.

-- The day of something spotted stands with its tick, not in a log.
create or replace function public.my_logs_for(p_list bigint)
returns table (entity_id bigint, logged boolean, wished boolean, rating smallint, last_at timestamptz, last_on date, logged_year integer)
language plpgsql stable set search_path = '' as $$
declare v_way text := public.my_way(p_list);
begin
  if v_way is null then return query select * from public.my_logs_by_thing(); return; end if;
  return query select coalesce(l.entity_id, t.entity_id), t.entity_id is not null, coalesce(l.wished, false), l.rating, coalesce(t.at, l.last_at),
      case when v_way = 'driven' then l.last_on else d.last_on end, case when v_way = 'driven' then l.logged_year end
    from public.my_logs_by_thing() l full join public.my_way_things(v_way) t on t.entity_id = l.entity_id
    left join (
      select coalesce(m.surviving_id, w.entity_id) as id, max(w.occurred_on) as last_on from public.way_ticks w
      left join public.entity_merges m on m.merged_id = w.entity_id and m.unmerged_at is null
      where w.user_id = (select auth.uid()) and w.way = v_way and w.occurred_on is not null
      group by 1) d on d.id = t.entity_id;
end $$;

-- Changed inside the functions as they are now, so other changes to them stay.
do $do$
declare
  page regprocedure := 'public.my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)'::regprocedure;
  long regprocedure := 'public.my_long_list_page(bigint,bigint,text,integer,integer,text,text,double precision,double precision)'::regprocedure;
  d text; x text[];
begin
  d := pg_get_functiondef(page);
  foreach x slice 1 in array array[
    ['mine.last_at, mine.logged_year,', 'mine.last_at, mine.last_on, mine.logged_year,'],
    ['bool_or(rating is not null) as rated', 'bool_or(rating is not null) as rated, bool_or(done and last_on is not null) as dated'],
    ['''rated'', s.rated,', '''rated'', s.rated, ''dated'', s.dated,'],
    -- Stands there twice: which rows, and their order in the answer.
    ['metres nulls last, sort_name, entity_id', $$case when p_sort = 'visited' and done then last_on end desc nulls last, case when p_sort = 'visited' then case when not done then 2 when logged then 0 else 1 end end,
      case when p_sort = 'visited' and done then last_at end desc nulls last,
      metres nulls last, sort_name, entity_id$$]] loop
    if strpos(d, x[1]) = 0 then raise exception 'my_list_page: not found: %', x[1]; end if;
    d := replace(d, x[1], x[2]);
  end loop;
  execute d;

  d := pg_get_functiondef(long);
  foreach x slice 1 in array array[
    ['p_sort not in (''logged'', ''az'', ''stars'')', 'p_sort not in (''logged'', ''az'', ''stars'', ''visited'')'],
    ['if p_sort = ''stars'' then top := reached;', 'if p_sort in (''stars'', ''visited'') then top := reached;'],
    -- Twice as well: for a few things, and for the whole list.
    ['''rated'', exists (', $$'dated', exists (select 1 from public.my_logs_by_thing() b where b.logged and b.last_on is not null and b.entity_id = any (own) and b.entity_id <> all (off)),
      'rated', exists ($$]] loop
    if strpos(d, x[1]) = 0 then raise exception 'my_long_list_page: not found: %', x[1]; end if;
    d := replace(d, x[1], x[2]);
  end loop;
  execute d;
end $do$;
