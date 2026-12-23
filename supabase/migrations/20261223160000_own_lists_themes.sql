set lock_timeout = '8s';
-- A maker picks a theme for any list, not only for one in "Something else" (Alex, 23 Dec 2026). Without a pick the list
-- keeps the themes of its category. And everything the edit page can set can be given while making the list.
do $$
declare d text := pg_get_functiondef('public.my_save_list(bigint,jsonb)'::regprocedure);
  v_old text := '  -- Other categories bring their own themes.
  if coalesce(p_fields ->> ''category'', v_type) <> ''other'' then p_fields := p_fields || ''{"themes": null}''; end if;
';
begin
  if strpos(d, v_old) = 0 then raise exception 'my_save_list has changed, look at this step again'; end if;
  execute replace(d, v_old, '');
end $$;

-- The app that is live while this runs calls it without the last two, which still works.
drop function public.my_new_list(text, text, jsonb, boolean, jsonb);
-- p_fields: as for my_save_list. p_ranked: numbered in the order of p_items.
create function public.my_new_list(p_name text, p_category text, p_items jsonb, p_public boolean, p_details jsonb default null,
  p_fields jsonb default '{}', p_ranked boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); l public.lists; v_type int; v_cat int; v_added bigint[]; v_first bigint;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 120 then raise exception 'Give the list a name'; end if;
  select id into v_type from public.entity_types where key = p_category and merged_into_id is null;
  if v_type is null then raise exception 'Pick a category'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own list' || v_me::text, 0));
  if (select count(*) from public.lists where owner_id = v_me) >= 200 then raise exception 'You can make up to 200 lists'; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class)
    values ('made_' || replace(gen_random_uuid()::text, '-', ''), 'Made in the app', v_type, 'finite') returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, kind, visibility, owner_id)
    values (v_cat, trim(p_name), public.free_slug(p_name, null), 'manual', 'private', v_me) returning * into l;
  v_added := (public.put_on_own_list(l, p_items)).added;
  if p_ranked then
    select entity_id into v_first from public.list_members where list_id = l.id and not excluded order by ordinal limit 1;
    if v_first is not null then perform public.my_list_move(l.id, v_first, 1); end if;
  end if;
  -- Your own list stands on Home.
  insert into public.list_follows (user_id, list_id, position)
    select v_me, l.id, coalesce(max(position), -1) + 1 from public.list_follows where user_id = v_me;
  perform public.refresh_list(l.id);
  perform public.my_save_list(l.id, coalesce(p_fields, '{}') - 'name' - 'category'
    || jsonb_build_object('details', p_details, 'visibility', case when p_public then 'public' else 'private' end));
  return jsonb_build_object('id', l.id::text, 'slug', l.slug);
end $$;
revoke execute on function public.my_new_list(text, text, jsonb, boolean, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.my_new_list(text, text, jsonb, boolean, jsonb, jsonb, boolean) to authenticated;
