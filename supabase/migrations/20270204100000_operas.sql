-- Operas beside musicals and plays: the composer below the name, the same theatres and seat areas to pick from, and a theatre
-- somebody named with an opera counts as a visit for theatre.
update public.log_field_defs set together = '{musical,play,opera}' where key in ('stand', 'venue');
do $$
declare f text; a text; b text; d text;
begin
  for f, a, b in values
    ('my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)',
      $x$e.attributes ->> 'director') end as local,$x$, $x$e.attributes ->> 'director', e.attributes ->> 'composer') end as local,$x$),
    ('saw_at(uuid,bigint[])', $x$when 'musical' then array['musical'] end$x$,
      $x$when 'musical' then array['musical'] when 'play' then array['musical'] when 'opera' then array['musical'] end$x$),
    ('admin_settle_names(jsonb)', $x$in ('musical', 'play') then 'first_year'$x$, $x$in ('musical', 'play', 'opera') then 'first_year'$x$)
  loop
    d := pg_get_functiondef(('public.' || f)::regprocedure);
    if strpos(d, a) = 0 then raise exception '% has changed: %', f, a; end if;
    execute replace(d, a, b);
  end loop;
end $$;
