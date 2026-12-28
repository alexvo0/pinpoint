-- Putting a list live goes in steps, and a step may take eight seconds. "American football venues" never got
-- through its first one (28 Dec 2026): it read every thing we have to see whether one is here already as a country
-- or a World Heritage Site, and then did all 311 at once. Now an index finds those, and a step looks at the clock.

create index entities_wikidata_of_places on public.entities ((attributes ->> 'wikidata')) where source in ('iso3166', 'unesco');

-- Looked up per thing, so it is always the index and never all of them.
do $$
declare f text := pg_get_functiondef('public.draft_place(public.list_drafts, integer)'::regprocedure); v_from int; v_to int; o text := 'where i.eid is null and e.qid = i.qid;';
begin
  v_from := strpos(f, '  update draft_now i set eid = e.id from ('); v_to := strpos(f, o);
  if v_from = 0 or v_to < v_from then raise exception 'draft_place has changed'; end if;
  execute left(f, v_from - 1) || $new$  update draft_now i set eid = e.id from (
      select n.id as row_id, s.id from draft_now n cross join lateral (
        select x.id from public.entities x
        where x.attributes ->> 'wikidata' = n.qid and x.source in ('iso3166', 'unesco') and x.status <> 'merged'
        order by x.source = 'iso3166' desc, x.natural_key like '%-%', x.natural_key limit 1) s
      where n.eid is null) e
    where i.id = e.row_id;$new$ || substr(f, v_to + length(o));
end $$;

-- One step of p_what, a small part at a time: larger when that goes fast, and it stops while there is time left.
create function public.draft_in_time(p_what text, d public.list_drafts, p_n int) returns int
language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz := clock_timestamp(); v_last timestamptz; v_took interval; v_size int := least(p_n, 25); v_got int; n int := 0;
begin
  loop
    v_last := clock_timestamp();
    if p_what = 'place' then v_got := public.draft_place(d, v_size);
    elsif p_what = 'change' then v_got := public.draft_change(d, v_size);
    elsif p_what = 'back' then v_got := public.draft_take_back(d, v_size);
    else
      -- Everything is there. Now it may be found.
      update public.entities e set status = 'active' where e.status = 'draft' and e.id in (
        select t.entity_id from public.list_draft_things t join public.entities x on x.id = t.entity_id
        where t.draft_id = d.id and t.made and x.status = 'draft' limit v_size);
      get diagnostics v_got = row_count;
    end if;
    n := n + v_got;
    v_took := clock_timestamp() - v_last;
    if v_took < interval '0.5 seconds' then v_size := v_size * 2; end if;
    v_size := least(v_size, p_n - n);
    exit when v_got = 0 or v_size <= 0 or clock_timestamp() + v_took * 2 > v_start + interval '4 seconds';
  end loop;
  return n;
end $$;
revoke all on function public.draft_in_time(text, public.list_drafts, int) from public, anon, authenticated;

do $$
declare f text := pg_get_functiondef('public.admin_draft_step(bigint, integer)'::regprocedure); v_from int; v_to int; o text; p text[];
begin
  foreach p slice 1 in array array[
    ['n := public.draft_place(d, p_n);', 'n := public.draft_in_time(''place'', d, p_n);'],
    ['n := public.draft_change(d, 100);', 'n := public.draft_in_time(''change'', d, p_n);'],
    ['n := public.draft_take_back(d, p_n);', 'n := public.draft_in_time(''back'', d, p_n);']] loop
    if strpos(f, p[1]) = 0 then raise exception 'admin_draft_step has changed: %', p[1]; end if;
    f := replace(f, p[1], p[2]);
  end loop;
  v_from := strpos(f, '      -- Everything is there. Now it may be found'); o := 'select count(*) into n from u;'; v_to := strpos(f, o);
  if v_from = 0 or v_to < v_from then raise exception 'admin_draft_step has changed: found'; end if;
  execute left(f, v_from - 1) || '      n := public.draft_in_time(''show'', d, 1000);' || substr(f, v_to + length(o));
end $$;
