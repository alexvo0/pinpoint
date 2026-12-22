-- Replaced by my_list_page, my_list_points and my_lists_progress_in_parts, which know about unticked things.
drop function if exists public.my_list_rows(bigint);
drop function if exists public.my_list_view(bigint, bigint);
drop function if exists public.my_lists_progress(bigint[]);
