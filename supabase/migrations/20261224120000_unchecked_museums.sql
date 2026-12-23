set lock_timeout = '8s';
-- One list of museums all over the world, made by computer from Wikidata, for the cities without a museum list picked by
-- hand (Alex, 23 Dec 2026). Nobody checked it, and the app says so.

-- 'unchecked' is for our own lists only: made by computer, not looked at yet. It never stands in the queue of the back-end.
alter table public.lists drop constraint lists_review_state_check;
alter table public.lists add constraint lists_review_state_check check (review_state in ('none', 'waiting', 'approved', 'declined', 'unchecked'));
comment on column public.lists.review_state is 'Pinpoint''s review. unchecked: a list of our own that nobody looked at yet. The mark is derived: org_approved_at gold, no owner and no maker_org_id purple (grey while unchecked), approved white, else grey.';

with made as (
  insert into public.catalogues (key, name, entity_type_id, size_class)
  select 'museums', 'Museums', t.id, 'large' from public.entity_types t where t.key = 'museum'
  on conflict (key) do nothing
  returning id
)
insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, default_order, review_state, description)
select made.id, 'Museums', 'museums', 'manual', true, 'public', 'rank', 'unchecked', 'Museums all over the world, best known first' from made;

-- "Mark as checked" in the back-end. The rest of the function stays as it is.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$
begin
  perform pg_temp.patch('public.admin_review_list(bigint,boolean)',
    'if l.owner_id is null and l.maker_org_id is null then raise', 'if l.owner_id is null and l.maker_org_id is null and not (p_approve and l.review_state = ''unchecked'') then raise');
  perform pg_temp.patch('public.admin_review_list(bigint,boolean)',
    'set review_state = case when p_approve then', 'set review_state = case when l.review_state = ''unchecked'' then ''none'' when p_approve then');
end $$;
