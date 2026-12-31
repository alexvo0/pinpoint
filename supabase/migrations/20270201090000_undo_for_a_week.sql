-- Undo of a list that went live works for a week, then what only undo needed goes (Alex, 31 Dec 2026). Until now it was emptied
-- after a month, which left most of the room taken: 22 MB of the 500.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- Things that came in through the back-end, once their rows in list_draft_things are gone. A load leaves their city alone.
create table public.came_by_hand (entity_id bigint primary key references public.entities(id) on delete cascade);
alter table public.came_by_hand enable row level security;
revoke all on public.came_by_hand from public, anon, authenticated;

create or replace function public.shorten_drafts() returns int language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  -- Again when somebody later added what was still open on such a list.
  select array_agg(d.id) into v_ids from public.list_drafts d join public.catalogue_edits e on e.id = d.edit_id
    where d.status = 'live' and e.created_at < now() - interval '7 days'
      and (d.shortened_at is null or exists (select 1 from public.list_draft_things t where t.draft_id = d.id and t.done and t.place <> '' offset 0));
  if v_ids is null then return 0; end if;
  update public.list_drafts set shortened_at = now() where id = any (v_ids);
  insert into public.came_by_hand select distinct entity_id from public.list_draft_things
    where draft_id = any (v_ids) and done and made and entity_id is not null on conflict do nothing;
  -- A next version knows by the list itself what is on it or was taken off. Only what it couldn't find there stays, in short,
  -- and what may be the same as something that still waits for an answer.
  delete from public.list_draft_things t using public.list_drafts d
    where d.id = t.draft_id and d.id = any (v_ids) and t.done
      and exists (select 1 from public.entities e join public.list_members m on m.list_id = d.list_id and m.entity_id = public.resolve_entity(e.id)
        where e.source = t.source and e.natural_key = t.key)
      and not exists (select 1 from public.list_draft_pairs p join public.list_draft_things o on o.id = p.b where p.a = t.id and not o.done)
      and not exists (select 1 from public.list_draft_pairs p join public.list_draft_things o on o.id = p.a where p.b = t.id and not o.done);
  update public.list_draft_things set place = '', what = '', countries = '{}', aliases = '{}', attributes = '{}', fields = '{}', before = null
    where draft_id = any (v_ids) and done;
  return cardinality(v_ids);
end $$;
revoke all on function public.shorten_drafts() from public, anon, authenticated;

-- Only when a list is handed in, by a workflow: tens of thousands of rows are too many for a tap on "Put live".
select pg_temp.put_in('public.admin_draft_step(bigint, integer)', '
      perform public.shorten_drafts();', '');
select pg_temp.put_in('public.admin_draft_start(bigint, boolean)', 'This is live for more than a month and', 'This is live for more than a week and');
