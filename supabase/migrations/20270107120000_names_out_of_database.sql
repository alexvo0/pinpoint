-- The last step of names_in_files: the names somebody can only search stand in files now, checked on the live app against
-- these tables (28 Dec 2026), so the tables and what searched them can go. It frees about 85 MB.
-- What stays: title_thing(), names_ours() and my_take_name(), and name_counts, which the imports write themselves.
set lock_timeout = '8s';

-- Never without the files: the first import that wrote them filled both folders.
do $$ begin
  if exists (select 1 from public.known_titles) and (select count(*) from storage.objects where bucket_id = 'names' and name in ('artists/index.json', 'titles/index.json')) < 2 then
    raise exception 'The files of names are not there yet: run the workflows "Known artists" and "Known titles" first';
  end if;
end $$;

drop function public.search_known_titles(text, text, int), public.search_known_artists(text, int), public.my_take_title(int), public.my_take_artist(int), public.count_names();
drop table public.known_titles, public.known_artists;
drop function public.plain_title(text), public.plain_artist(text), public.title_kind(smallint);
