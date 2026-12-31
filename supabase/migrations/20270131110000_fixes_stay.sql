-- Fixes to a few things of a live list (`fixes` in the file that is handed in, 31 Dec 2026) are kept like an edit by hand:
-- what the source says stands under overrides, so the next import leaves them alone, and the old name still finds the thing.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- p_was: what each field said before. What stood under overrides already is older, so it wins.
create function public.keep_fix(p_id bigint, p_was jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.entities set overrides = p_was || overrides where id = p_id;
  if p_was ->> 'name' is not null then
    insert into public.entity_aliases (entity_id, alias, source) values (p_id, p_was ->> 'name', 'pinpoint') on conflict do nothing;
  end if;
end $$;
revoke all on function public.keep_fix(bigint, jsonb) from public, anon, authenticated;

select pg_temp.put_in('public.draft_change(public.list_drafts,integer)', '    if t.answer = ''off'' then
      update public.entities set overrides = overrides ||', '    if d.about ? ''fixes'' then
      if t.answer is distinct from ''off'' then
        perform public.write_entity_fields(e.id, (select jsonb_object_agg(key, value -> ''now'') from jsonb_each(t.fields)));
        perform public.keep_fix(e.id, (select jsonb_object_agg(key, coalesce(v_old -> key, ''null'')) from jsonb_each(t.fields)));
      end if;
    elsif t.answer = ''off'' then
      update public.entities set overrides = overrides ||');

-- Fixes that were saved before this was there.
select public.keep_fix(t.entity_id, t.before -> 'fields') from public.list_drafts d join public.list_draft_things t on t.draft_id = d.id
where d.about ? 'fixes' and d.status = 'live' and t.done and t.change = 'changed' and t.answer is distinct from 'off' and t.before -> 'fields' is not null;
update public.entities e set overrides = (e.overrides - array(select jsonb_object_keys(t.fields))) || coalesce(t.before -> 'overrides', '{}') from public.list_drafts d join public.list_draft_things t on t.draft_id = d.id
where d.about ? 'fixes' and d.status = 'live' and t.done and t.change = 'changed' and t.answer = 'off' and t.entity_id = e.id;
