-- A work says who made it below its name on a list: an album its artist, a board game its designer, a book its author,
-- a film its director (rule 11 of "How Pinpoint's content is structured"). For later shows the first two as well.
do $$
declare f text; a text; b text; d text;
begin
  for f, a, b in values
    ('my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)',
      $x$case when e.attributes ? 'known' then e.attributes ->> 'address' end as local,$x$,
      $x$case when e.attributes ? 'known' then e.attributes ->> 'address' else coalesce(e.attributes ->> 'artist', e.attributes ->> 'designer', e.attributes ->> 'author', e.attributes ->> 'director') end as local,$x$),
    ('my_later()', $x$'museum_type')),$x$, $x$'museum_type', 'artist', 'designer')),$x$)
  loop
    d := pg_get_functiondef(('public.' || f)::regprocedure);
    if strpos(d, a) = 0 then raise exception '% has changed: %', f, a; end if;
    execute replace(d, a, b);
  end loop;
end $$;
