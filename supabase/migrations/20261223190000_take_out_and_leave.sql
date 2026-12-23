-- Everything somebody logged, to take away as a file, and an account that its owner can delete.

-- One page of your own logs with what they are about, oldest first. Ask again with the last id until it is empty.
create function public.my_logs_export(p_after bigint default 0, p_limit int default 1000) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id::text, 'name', e.canonical_name, 'category', coalesce(up.name, t.name),
      'city', coalesce(
        (select c.canonical_name from public.containment_closure g
           join public.entities c on c.id = g.ancestor_id
           join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
         where g.descendant_id = e.id and g.kind = 'geographic' and g.depth > 0 order by g.depth, c.id limit 1),
        nullif(e.attributes ->> 'city', '')),
      'countries', (select jsonb_agg(x ->> 'name') from jsonb_array_elements(public.thing_countries(e.id)) x),
      'address', nullif(e.attributes ->> 'address', ''), 'lat', e.lat, 'lng', e.lng,
      'status', o.status, 'day', case when o.occurred_precision <> 'unknown' then o.occurred_on end, 'prec', o.occurred_precision,
      'rating', o.rating, 'note', o.note, 'review', o.review, 'mode', nullif(o.mode::text, 'default'),
      'amount', o.value_amount, 'currency', o.value_currency, 'fields', o.fields, 'visibility', o.visibility, 'created', o.created_at,
      'with', (select jsonb_agg(c.companion_name order by c.id) from public.log_companions c where c.log_id = o.id and c.companion_name is not null),
      'photos', (select count(*) from public.log_photos p where p.log_id = o.id)
    ) order by o.id), '[]')
  from (
    select l.*, coalesce(m.surviving_id, l.entity_id) as thing
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = (select auth.uid()) and l.id > p_after
    order by l.id limit least(greatest(p_limit, 1), 1000)
  ) o
  join public.entities e on e.id = o.thing
  join public.entity_types t on t.id = e.entity_type_id
  left join public.entity_types up on up.id = t.shown_under_id
$$;
revoke all on function public.my_logs_export(bigint, int) from public, anon;
grant execute on function public.my_logs_export(bigint, int) to authenticated;

-- Deletes the account of whoever asks, with everything that hangs on it. Lists others follow stay with them as a copy
-- without a maker. The files of photos are removed by the app, which has to do that first (src/app/account-actions.ts).
create function public.my_delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_mine bigint[]; v_list bigint;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if public.is_admin() then raise exception 'An admin can''t delete their own account' using errcode = '42501'; end if;

  select array_agg(id) into v_mine from public.entities where created_by = me and status in ('draft', 'unchecked');
  for v_list in select id from public.lists where owner_id = me order by id loop
    perform public.my_delete_list(v_list);
  end loop;

  delete from public.logs where user_id = me;
  delete from public.log_companions where companion_user_id = me and companion_name is null;
  update public.log_companions set companion_user_id = null where companion_user_id = me;

  -- What this person put on somebody else's private list becomes that maker's, or nobody could see it any more.
  update public.entities e set created_by = o.owner_id
  from (
    select distinct on (m.entity_id) m.entity_id, l.owner_id
    from public.list_members m join public.lists l on l.id = m.list_id
    where m.entity_id = any(v_mine) and not m.excluded and l.owner_id <> me
    order by m.entity_id, l.id
  ) o
  where e.id = o.entity_id and e.status = 'draft';
  perform public.drop_unused(to_jsonb(v_mine));

  delete from auth.users where id = me;
end $$;
revoke all on function public.my_delete_account() from public, anon;
grant execute on function public.my_delete_account() to authenticated;
