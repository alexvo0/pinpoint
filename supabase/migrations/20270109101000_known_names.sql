-- A McDonald's at an airport, a station or an address in another script has a name people from elsewhere know (attribute
-- `known`, "Arlanda Airport"). That is what it is called; its own address stands below it (Alex, 28 Dec 2026).
do $$
declare f text; a text; b text; d text; long text := $x$coalesce(nullif(%s.attributes ->> 'known', ''), nullif(%s.attributes ->> 'address', ''))$x$;
begin
  for f, a, b in values
    ('compare_list(text,text,text,integer,integer)', $x$nullif(p.attributes->>'address', '')$x$, replace(long, '%s', 'p')),
    ('facts_of(uuid,bigint,bigint,boolean,boolean)', $x$'street', e.attributes ->> 'address'$x$, $x$'street', $x$ || replace(long, '%s', 'e')),
    ('friends_newest(integer)', $x$nullif(e.attributes->>'address', '')$x$, replace(long, '%s', 'e')),
    ('maybe_same(bigint)', $x$'street', e.attributes ->> 'address'$x$, $x$'street', $x$ || replace(long, '%s', 'e')),
    ('my_logs_page(text,text,text,integer,integer,text)', $x$nullif(e.attributes->>'address', '') as street$x$, replace(long, '%s', 'e') || ' as street'),
    ('my_this_day(date)', $x$nullif(e.attributes->>'address', '')$x$, replace(long, '%s', 'e')),
    ('my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)', $x$e.attributes->>'address' as street,$x$,
      replace(long, '%s', 'e') || $x$ as street, case when e.attributes ? 'known' then e.attributes ->> 'address' end as local,$x$),
    ('my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)', $x$'street', street,$x$, $x$'street', street, 'local', local,$x$)
  loop
    d := pg_get_functiondef(('public.' || f)::regprocedure);
    if strpos(d, a) = 0 then raise exception '% has changed: %', f, a; end if;
    execute replace(d, a, b);
  end loop;
end $$;
