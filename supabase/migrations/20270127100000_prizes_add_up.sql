-- A list that goes live adds its prize to what we had already: before, only a thing it brought in got one. A list only
-- knows its own prize, so prizes add up and one is never taken off by another list.
create function public.add_prizes(had jsonb, now jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(p.x order by p.at), '[]') from (
    select a.x, a.at from jsonb_array_elements(case when jsonb_typeof(had) = 'array' then had else '[]' end) with ordinality a(x, at)
    union all
    select b.x, 1000 + b.at from jsonb_array_elements(case when jsonb_typeof(now) = 'array' then now else '[]' end) with ordinality b(x, at)
    where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(had) = 'array' then had else '[]' end) h(x)
      -- The same prize, whatever year the thing has it for already.
      where regexp_replace(coalesce(h.x ->> 'name', h.x #>> '{}'), ' \d{4}$', '') = regexp_replace(coalesce(b.x ->> 'name', b.x #>> '{}'), ' \d{4}$', ''))) p
$$;
revoke execute on function public.add_prizes(jsonb, jsonb) from public, anon, authenticated;

-- What one thing of a draft brings. What it added is kept, so undo takes off that and nothing else.
create function public.draft_prizes(t public.list_draft_things) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_had jsonb; v_all jsonb; v_added jsonb;
begin
  select coalesce(attributes -> 'awards', '[]') into v_had from public.entities where id = t.entity_id and not overrides ? 'a.awards' for update;
  if not found then return null; end if;
  v_all := public.add_prizes(v_had, t.attributes -> 'awards');
  select jsonb_agg(x) into v_added from jsonb_array_elements(v_all) x where not v_had @> jsonb_build_array(x);
  if v_added is null then return null; end if;
  update public.entities set attributes = attributes || jsonb_build_object('awards', v_all), updated_at = now() where id = t.entity_id;
  return jsonb_build_object('added', v_added);
end $$;
revoke execute on function public.draft_prizes(public.list_draft_things) from public, anon, authenticated;

create function public.draft_prizes_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.done and not old.done then
    if new.change = 'new' and not new.made and new.attributes ? 'awards' then new.before := public.draft_prizes(new); end if;
  elsif old.done and not new.done and old.change = 'new' and old.before ? 'added' then
    update public.entities e set attributes = case when x.left_over is null then e.attributes - 'awards' else e.attributes || jsonb_build_object('awards', x.left_over) end
    from (select jsonb_agg(a) as left_over from public.entities o, jsonb_array_elements(o.attributes -> 'awards') a
      where o.id = old.entity_id and not old.before -> 'added' @> jsonb_build_array(a)) x
    where e.id = old.entity_id;
    new.before := null;
  end if;
  return new;
end $$;
revoke execute on function public.draft_prizes_follow() from public, anon, authenticated;
create trigger draft_prizes_follow before update of done on public.list_draft_things for each row execute function public.draft_prizes_follow();

-- The lists that are live already: what we had and never got its prize. Some tens of things, mostly museums.
do $$
declare t public.list_draft_things;
begin
  for t in select x.* from public.list_draft_things x join public.list_drafts d on d.id = x.draft_id
    where d.status = 'live' and x.change = 'new' and x.done and not x.made and x.entity_id is not null and x.attributes ? 'awards' order by x.id loop
    update public.list_draft_things set before = public.draft_prizes(t) where id = t.id;
  end loop;
end $$;
