-- Ratings (Alex, 23 Dec 2026): in stars or out of 10, as somebody prefers. A rating itself stays 1 to 10 (half stars);
-- only how it shows and is asked differs, so switching changes nothing that was given.
set lock_timeout = '8s';

alter table public.profiles add column rating_out_of smallint not null default 5
  constraint profiles_rating_out_of_check check (rating_out_of in (5, 10));
comment on column public.profiles.rating_out_of is
  'How this person sees and gives ratings: 5 is stars in half steps, 10 is whole numbers. logs.rating is 1 to 10 either way.';
grant update (rating_out_of) on public.profiles to authenticated;

-- "Your rating" on a list: what you rated, then what you logged without a rating, then what is ticked through another log,
-- then the rest. my_list_page() as it is live, with only that order changed (it stands there twice).
do $$
declare
  d text := pg_get_functiondef('public.my_list_page'::regproc);
  was constant text := 'case when p_sort = ''stars'' then rating end desc nulls last,';
  n int := (length(d) - length(replace(d, was, ''))) / length(was);
begin
  if n <> 2 then raise exception 'my_list_page has changed: % times the order by stars', n; end if;
  execute replace(d, was, was || ' case when p_sort = ''stars'' then case when logged then 0 when done then 1 else 2 end end,');
end $$;
