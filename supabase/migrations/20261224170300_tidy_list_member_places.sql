-- As the file before this one: written again and again by the loads, now once without the holes and list by list.
set local lock_timeout = '3s';
cluster public.list_member_places using list_member_places_pkey;
analyze public.list_member_places;
