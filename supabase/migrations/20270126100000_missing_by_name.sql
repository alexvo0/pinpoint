-- Adding a bird that is missing (Alex, 30 Dec 2026: "For birds can we not add a new one without map?", and "Also holds for other
-- lists that are not geo-based"). A catalogue of works, products or people takes one by its name: no spot, no country. It counts at once for who adds it and waits with the other names in To review.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.list_waiting drop constraint list_waiting_how_check;
alter table public.list_waiting add constraint list_waiting_how_check check (how in ('source', 'map', 'here', 'pin', 'address', 'file', 'host', 'kept', 'name'));

-- p_item for one of these: {name, qid?, latin?}. The number is that of Wikidata, out of our own file; an admin sees it before it counts for anybody else.
create function public.named_thing(p_list bigint, p_item jsonb, p_type int, out id bigint, out made boolean)
language plpgsql security definer set search_path = '' as $$
declare v_qid text := substring(p_item ->> 'qid' from '^Q[1-9][0-9]{0,8}$'); v_name text := trim(p_item ->> 'name'); t record;
begin
  made := false;
  -- Ours already, though not on this list.
  select e.id into named_thing.id from public.entities e where e.id = public.title_thing(substr(v_qid, 2)::int) and e.entity_type_id = p_type and e.status = 'active';
  -- They added it before.
  if id is null then select e.id into named_thing.id from public.list_waiting w join public.entities e on e.id = w.entity_id
    where w.user_id = auth.uid() and w.list_id = p_list and (e.attributes ->> 'wikidata' = v_qid or public.f_unaccent(e.canonical_name) = public.f_unaccent(v_name)) limit 1; end if;
  if id is not null then return; end if;
  t := public.own_thing(jsonb_build_object('name', v_name), p_type);
  id := t.id; made := t.made;
  update public.entities e set attributes = e.attributes || jsonb_strip_nulls(jsonb_build_object('wikidata', v_qid, 'latin_name', nullif(left(trim(p_item ->> 'latin'), 100), ''))) where e.id = named_thing.id;
  -- What an admin adds is on the list at once, so the next import has to find it by its number.
  if public.is_admin() and v_qid is not null and public.title_thing(substr(v_qid, 2)::int) is null then
    update public.entities e set source = 'wikidata', natural_key = v_qid, source_ref = 'https://www.wikidata.org/wiki/' || v_qid where e.id = named_thing.id; end if;
end $$;
revoke all on function public.named_thing(bigint, jsonb, int) from public, anon, authenticated;

select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', 'v_live boolean := public.is_admin();', 'v_live boolean := public.is_admin(); v_named boolean;');
select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', 'x.id = p_list and x.takes_missing and x.owner_id is null', 'x.id = p_list and (x.takes_missing or public.takes_new(x.id)) and x.owner_id is null');
select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', $a$if (p_item ->> 'lat') is null or$a$,
  $a$select y.primitive in ('work', 'product', 'person') into v_named from public.catalogues c join public.entity_types y on y.id = c.entity_type_id where c.id = l.catalogue_id;
  if not l.takes_missing and not coalesce(v_named, false) then raise exception 'Nothing can be added to that list'; end if;
  if v_named then null; elsif (p_item ->> 'lat') is null or$a$);
select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', $a$t := public.own_thing(p_item - 'kind', v_type);$a$,
  $a$if v_named then t := public.named_thing(l.id, p_item, v_type); else t := public.own_thing(p_item - 'kind', v_type); end if;$a$);
select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', 'if t.made then', 'if t.made and not v_named then');

-- No catalogues, but lists of a kind that people own or fly more of than we have.
update public.lists set takes_missing = true where slug in ('lego-sets', 'plane-types') and is_official and owner_id is null;

-- Picked out of our file: then we know what it is, and nobody has to look it up.
select pg_temp.put_in('public.admin_new_names()', 'e.entity_type_id, public.f_unaccent', $a$e.entity_type_id, e.attributes ->> 'wikidata' as qid, public.f_unaccent$a$);
select pg_temp.put_in('public.admin_new_names()', 'min(canonical_name) as name,', 'min(canonical_name) as name, min(qid) as qid,');
select pg_temp.put_in('public.admin_new_names()', $a$'looked', k.type_id is not null, 'found', k.found,$a$,
  $a$'looked', o.qid is not null or k.type_id is not null, 'found', case when o.qid is not null then jsonb_build_object('qid', o.qid, 'type', t.key, 'name', o.name) else k.found end,$a$);
select pg_temp.put_in('public.admin_new_names()', $a$substr(k.found ->> 'qid', 2)$a$, $a$substr(coalesce(o.qid, k.found ->> 'qid'), 2)$a$);
