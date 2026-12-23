-- Parts of a list by a fact of its things, next to the parts by place: indoor or outdoor on karting tracks.
-- Which facts a category offers belongs with the category. They only filter; following one comes later.
set lock_timeout = '8s';

create table public.category_facts (
  entity_type_id integer not null references public.entity_types(id) on delete cascade,
  -- The key in entities.attributes.
  key text not null check (key ~ '^[a-z][a-z_]{0,29}$'),
  position smallint not null default 1 check (position between 1 and 3),
  primary key (entity_type_id, key),
  unique (entity_type_id, position)
);
alter table public.category_facts enable row level security;
create policy "category_facts are public" on public.category_facts for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.category_facts from anon, authenticated;
grant select on public.category_facts to anon, authenticated;

insert into public.category_facts (entity_type_id, key)
select id, 'setting' from public.entity_types where key = 'karting_track';

-- A part by a fact is 'setting:indoor': the attribute and its value, without regard to capitals.
create function public.fact_matches(p_attributes jsonb, p_fact text) returns boolean
language sql immutable as $$
  select p_fact is null or coalesce(lower(p_attributes ->> split_part(p_fact, ':', 1)) = split_part(p_fact, ':', 2), false)
$$;
revoke execute on function public.fact_matches(jsonb, text) from public;
grant execute on function public.fact_matches(jsonb, text) to anon, authenticated;

-- The fact parts of a list, or of one place on it: per fact how many things say something, and how many say each.
create function public.list_facts(p_list bigint, p_part bigint default null) returns jsonb
language sql stable set search_path = '' as $$
  with m as (
    select e.attributes
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    where lm.list_id = p_list and not lm.excluded
      and (p_part is null or exists (select 1 from public.list_member_places pc
                                     where pc.list_id = p_list and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  f as (
    select cf.key, cf.position from public.lists l
    join public.catalogues c on c.id = l.catalogue_id
    join public.category_facts cf on cf.entity_type_id = c.entity_type_id
    where l.id = p_list
  ),
  v as (
    select f.key, f.position, lower(m.attributes ->> f.key) as value, min(m.attributes ->> f.key) as name, count(*)::int as members
    from f join m on m.attributes ->> f.key is not null
    group by 1, 2, 3
  )
  select jsonb_build_object(
    'total', (select count(*) from m),
    'facts', coalesce((
      select jsonb_agg(jsonb_build_object('key', x.key, 'known', x.known, 'values', x.options) order by x.position)
      from (select key, position, sum(members)::int as known,
                   jsonb_agg(jsonb_build_object('value', value, 'name', name, 'members', members) order by members desc, value) as options
            from v group by key, position) x), '[]'::jsonb))
$$;
revoke execute on function public.list_facts(bigint, bigint) from public;
grant execute on function public.list_facts(bigint, bigint) to anon, authenticated;

-- The page, the points and the map of a list take a fact part too. A new argument means a new function, so the old
-- one goes first; without the argument a call still works, so the app that is live keeps running.
create function pg_temp.add_fact(p_fn regprocedure, p_after text, p_where text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); v_name text; v_sig text;
begin
  if strpos(d, p_after) = 0 or strpos(d, p_where) = 0 then raise exception '% has changed', p_fn; end if;
  select proname into v_name from pg_proc where oid = p_fn;
  d := replace(d, p_after, p_after || ', p_fact text DEFAULT NULL::text');
  d := replace(d, p_where, p_where || ' and public.fact_matches(e.attributes, p_fact)');
  execute format('drop function %s', p_fn);
  execute d;
  select pg_get_function_identity_arguments(oid) into v_sig from pg_proc where proname = v_name and pronamespace = 'public'::regnamespace;
  execute format('revoke execute on function public.%I(%s) from public', v_name, v_sig);
  execute format('grant execute on function public.%I(%s) to anon, authenticated', v_name, v_sig);
end $$;

select pg_temp.add_fact('public.my_list_page(bigint,bigint,text,text,text,int,int)',
  'p_offset integer DEFAULT 0', 'where lm.list_id = p_list_id and not lm.excluded');
select pg_temp.add_fact('public.my_list_points(bigint,bigint,int)',
  'p_max integer DEFAULT 4000', 'where lm.list_id = p_list_id and not lm.excluded and e.lat is not null and e.lng is not null');
select pg_temp.add_fact('public.my_list_map(bigint,bigint,double precision,double precision,double precision,double precision,double precision,int,int)',
  'p_single integer DEFAULT 600', 'where lm.list_id = p_list_id and not lm.excluded and e.lat is not null and e.lng is not null');
drop function pg_temp.add_fact(regprocedure, text, text);
