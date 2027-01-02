-- A film, book, series or game out of somebody's file that even our name files don't have comes under To review only once two
-- people have it (Alex, 2 Jan 2027): one reading history can bring hundreds. Until then it counts for who brought it, as before.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.put_in('public.admin_new_names()', 'from public.list_waiting w join public.entities e on e.id = w.entity_id and e.geog is null', $a$from (
          select v.* from (
            select x.*, x.how = 'file' and y.key in ('film', 'book', 'series', 'video_game') as title,
              min(x.user_id::text) over same <> max(x.user_id::text) over same as two
            from public.list_waiting x join public.entities n on n.id = x.entity_id join public.entity_types y on y.id = n.entity_type_id
            window same as (partition by x.list_id, n.entity_type_id, public.f_unaccent(n.canonical_name))) v
          where not v.title or v.two) w
        join public.entities e on e.id = w.entity_id and e.geog is null$a$);
