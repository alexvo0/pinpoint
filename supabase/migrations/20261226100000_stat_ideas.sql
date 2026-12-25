set lock_timeout = '8s';
-- What you can choose from when you pin stats: the numbers of the lists asked for, as they would stand on your profile,
-- so never measured from your home city. Only lists you follow and don't hide, with at least two things ticked. The app asks
-- for a few lists at a time, because each costs one reading of your logs.
create or replace function public.my_stat_ideas(p_list_ids bigint[]) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug, 'category', t.key, 'icon', l.icon, 'hue', l.hue,
                                               'raw', r.j - 'price') order by x.nr), '[]'::jsonb)
  from unnest(p_list_ids[1:30]) with ordinality x(id, nr)
  join public.list_follows w on w.list_id = x.id and w.user_id = (select auth.uid())
  join public.lists l on l.id = x.id
  left join public.catalogues c on c.id = l.catalogue_id
  left join public.entity_types t on t.id = c.entity_type_id
  cross join lateral (select public.facts_of(w.user_id, l.id, null, false, false) as j offset 0) r
  where not public.list_progress_hidden(w.user_id, l.id)
    and (l.visibility <> 'private' or l.owner_id = w.user_id or l.left_at is not null
         or (l.owner_id is not null and l.taken_down_at is null and public.i_joined(l.id)))
    and (r.j ->> 'done')::int > 1
$$;
revoke execute on function public.my_stat_ideas(bigint[]) from public, anon;
grant execute on function public.my_stat_ideas(bigint[]) to authenticated;
