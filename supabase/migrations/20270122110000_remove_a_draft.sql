-- A waiting list or update can be removed from To review and put back (Alex, 30 Dec 2026: "should be an option in back end to remove").
-- It stays in list_drafts as 'removed', so a list that comes in again under the same key stays away. Nothing in the app ever saw it.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.list_drafts drop constraint list_drafts_status_check, add column removed_at timestamptz,
  add constraint list_drafts_status_check check (status in ('waiting', 'going', 'live', 'leaving', 'removed'));

select pg_temp.put_in('public.admin_drafts()', $q$where w.status <> 'live' or (w.kind = 'new'$q$, $q$where w.status not in ('live', 'removed') or (w.status = 'live' and w.kind = 'new'$q$);
select pg_temp.put_in('public.admin_draft(bigint)', $q$'new_under', $q$, $q$'removed_at', d.removed_at, 'new_under', $q$);
select pg_temp.put_in('public.draft_to_change(bigint)', $q$then raise exception 'That list is not waiting any more'; end if;$q$,
  $q$then raise exception 'That list is not waiting any more'; end if;
  if d.status = 'removed' then raise exception 'You removed this one. Put it back first'; end if;$q$);
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$then raise exception 'That list is not waiting any more'; end if;$q$,
  $q$then raise exception 'That list is not waiting any more'; end if;
  if d.status = 'removed' then raise exception 'You removed this one. Put it back first'; end if;$q$);
-- Going back takes the place of the one that was removed.
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$x.key = d.key and x.status <> 'live') then$q$, $q$x.key = d.key and x.status not in ('live', 'removed')) then$q$);
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$    update public.list_drafts set status = 'leaving' where id = p_id;$q$,
  $q$    delete from public.list_drafts x where x.key = d.key and x.status = 'removed';
    update public.list_drafts set status = 'leaving' where id = p_id;$q$);

create function public.admin_draft_remove(p_id bigint, p_away boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.list_drafts;
begin
  perform public.require_admin();
  select * into d from public.list_drafts where id = p_id for update;
  if d.id is null then raise exception 'That list is not waiting any more'; end if;
  if d.status = (case when p_away then 'removed' else 'waiting' end) then return; end if;
  if d.status <> (case when p_away then 'waiting' else 'removed' end) then raise exception 'Only a list that waits can be removed'; end if;
  update public.list_drafts set status = case when p_away then 'removed' else 'waiting' end, removed_at = case when p_away then now() end where id = p_id;
end $$;

create function public.admin_removed_drafts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', d.id::text, 'name', d.name, 'kind', d.kind, 'at', d.removed_at, 'type', coalesce(d.answers ->> 'category', d.about -> 'category' ->> 'key'),
      'icon', coalesce(g.icon, d.about -> 'category' ->> 'icon'), 'hue', coalesce(g.hue, d.about -> 'category' ->> 'hue')) order by d.removed_at desc), '[]')
    from public.list_drafts d left join public.entity_types g on g.key = d.about ->> 'under' where d.status = 'removed');
end $$;
revoke all on function public.admin_draft_remove(bigint, boolean), public.admin_removed_drafts() from public, anon;
grant execute on function public.admin_draft_remove(bigint, boolean), public.admin_removed_drafts() to authenticated;

-- Alex's first: taken off To review by hand on 30 Dec 2026, before there was a button.
update public.list_drafts set status = 'removed', removed_at = '2026-12-30 08:25+00' where key = 'turner_prize' and list_id is null and status = 'live';
