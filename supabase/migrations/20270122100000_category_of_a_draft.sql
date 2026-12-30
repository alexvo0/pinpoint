-- The category of a waiting list can be chosen while it is looked at (Alex, 30 Dec 2026: "Why can't I change the category when approving a new list?").
-- answers.under is {"key": "golf"}, one we have, or {"name": "Golf", "theme": "sports", "icon": "Golf", "hue": "nature"}, a new one that is made on going live.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

/* One of ours that people know by this name, so Golf is never made twice. */
create function public.heading_called(p_name text) returns text
language sql stable set search_path = '' as $$
  select key from public.entity_types where merged_into_id is null and shown_under_id is null and used_for <> 'things'
    and lower(trim(p_name)) in (lower(name), lower(heading), lower(plural)) order by lower(coalesce(heading, plural, name)) = lower(trim(p_name)) desc, id limit 1
$$;
revoke all on function public.heading_called(text) from public, anon, authenticated;

select pg_temp.put_in('public.admin_draft(bigint)', $q$'under', d.about ->> 'under',$q$,
  $q$'under', case when d.answers ? 'under' then d.answers -> 'under' ->> 'key'
      -- Else what it came with, or what its kind stands under.
      else coalesce(d.about ->> 'under', (select coalesce(o.key, case when t.used_for <> 'things' then t.key end) from public.entity_types t left join public.entity_types o on o.id = t.shown_under_id
        where t.key = coalesce(d.answers ->> 'category', d.about -> 'category' ->> 'key') and t.merged_into_id is null)) end, 'new_under', case when d.answers -> 'under' ? 'name' then d.answers -> 'under' end,$q$);

select pg_temp.put_in('public.admin_draft_save(bigint,jsonb)', $q$array['name', 'category', 'questions', 'check']$q$, $q$array['name', 'category', 'under', 'questions', 'check']$q$);
select pg_temp.put_in('public.admin_draft_save(bigint,jsonb)', $q$  if p_fields ? 'check' then$q$, $q$  if p_fields ? 'under' then
    v := p_fields -> 'under';
    if v ? 'name' and public.heading_called(v ->> 'name') is not null then v := jsonb_build_object('key', public.heading_called(v ->> 'name')); end if;
    if v = 'null' then update public.list_drafts set answers = answers - 'under' where id = p_id;
    else
      if v ? 'key' then perform public.heading_id(v ->> 'key');
      elsif length(trim(coalesce(v ->> 'name', ''))) not between 1 and 60 then raise exception 'Give the category a name';
      elsif exists (select 1 from public.entity_types where merged_into_id is null and lower(name) = lower(trim(v ->> 'name'))) then raise exception 'That is something people tick. Pick another name';
      elsif not exists (select 1 from public.themes where key = v ->> 'theme') then raise exception 'Pick a theme';
      elsif coalesce(v ->> 'icon', '') !~ '^[A-Za-z]{2,40}$' or coalesce(v ->> 'hue', '') !~ '^[a-z]{2,20}$' then raise exception 'Pick an icon and a colour'; end if;
      update public.list_drafts set answers = answers || jsonb_build_object('under', case when v ? 'key' then jsonb_build_object('key', v ->> 'key')
        else jsonb_build_object('name', trim(v ->> 'name'), 'theme', v ->> 'theme', 'icon', v ->> 'icon', 'hue', v ->> 'hue') end) where id = p_id;
    end if;
  end if;
  if p_fields ? 'check' then$q$);

-- Going live makes it so. A kind that is new too takes the category itself; one we have only gives this list another category.
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', 'v_list bigint; v_ids bigint[];', 'v_list bigint; v_ids bigint[]; u jsonb; v_under text;');
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$and merged_into_id is null;
    if v_type is null then$q$, $q$and merged_into_id is null;
    u := d.answers -> 'under'; v_under := case when u is null then d.about ->> 'under' else u ->> 'key' end;
    if u ? 'name' then v_under := public.heading_called(u ->> 'name'); end if;
    if v_type is null and u is not null then
      c := c - array['heading', 'shown_under'] || case when v_under is not null then jsonb_build_object('shown_under', v_under)
        else jsonb_build_object('heading', u ->> 'name', 'themes', jsonb_build_array(u ->> 'theme'), 'icon', u ->> 'icon', 'hue', u ->> 'hue') end;
      v_under := null;
    elsif u is not null and v_under is null then
      v_under := public.admin_new_category(u ->> 'name', false);
      perform public.write_category_fields((select id from public.entity_types where key = v_under), jsonb_build_object('heading', u ->> 'name', 'used_for', 'lists', 'themes', jsonb_build_array(u ->> 'theme'), 'icon', u ->> 'icon', 'hue', u ->> 'hue'));
    end if;
    if v_type is null then$q$);
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$g.id = public.heading_id(d.about ->> 'under')$q$, $q$g.id = public.heading_id(v_under)$q$);
