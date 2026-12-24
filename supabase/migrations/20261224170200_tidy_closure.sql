-- The loads of 22 and 23 December wrote these tables again and again: they take twice the room they need, in memory too.
set local lock_timeout = '3s';
cluster public.containment_closure using containment_closure_desc_idx;
analyze public.containment_closure;
