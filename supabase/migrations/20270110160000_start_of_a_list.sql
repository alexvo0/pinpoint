-- What the page of a list asks first, by the name in its address: its parts, its length and order, and what Follow does.
-- The page knew only that name, so it waited for the list itself before it could ask these three. Now they go out together.
-- With the rights of who asks: nothing for a list they can't see.
create function public.list_start(p_slug text) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('basics', public.list_basics(l.id), 'mode', public.list_follow_mode(l.id),
    'parts', coalesce((select jsonb_agg(to_jsonb(p) - 'n' order by p.n) from public.list_parts(l.id) with ordinality as p(entity_id, name, members, part_type, n)), '[]'))
  from public.lists l where l.slug = p_slug;
$$;
revoke all on function public.list_start(text) from public, anon, authenticated;
grant execute on function public.list_start(text) to anon, authenticated;
