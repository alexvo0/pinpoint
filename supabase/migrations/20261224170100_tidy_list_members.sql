-- Every row was just written again, which leaves the old ones behind as holes. This writes the table once more without them,
-- list by list, so that a list lies together on disk. In a file of its own: holes can only go after the change that made them.
set local lock_timeout = '3s';
cluster public.list_members using list_members_pkey;
analyze public.list_members;
