-- Old structure that nothing reads, taken out (Alex, 26 Dec 2026).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. user_list_progress: counts per person and list that were worked out again after every tick, for a page that now asks the
-- database directly (my_lists_progress_in_parts()). First out of everything that kept it up to date.
do $do$
declare d text := pg_get_functiondef('public.refresh_list(bigint)'::regprocedure); n int := strpos(d, '  -- Same counting as recompute_user_progress()');
begin
  if n = 0 or strpos(substr(d, n), 'refresh_') > 0 then raise exception 'refresh_list() has changed, look at this step again'; end if;
  execute rtrim(left(d, n - 1), E' \n') || E'\nend $function$';
end $do$;
select pg_temp.put_in('public.admin_draft_step(bigint, integer)', '      -- New things have no logs yet.
      select array_agg(entity_id) into v_old from public.list_draft_things where draft_id = p_id and done and not made;
', '');
select pg_temp.put_in('public.admin_draft_step(bigint, integer)', ' v_edit bigint; v_old bigint[];', ' v_edit bigint;');
do $do$
declare p record; d text;
begin
  for p in select f.oid::regprocedure as fn from pg_proc f where f.pronamespace = 'public'::regnamespace and f.prosrc ~ 'perform public\.recompute_(touched|user_progress)\(' and f.proname not like 'recompute\_%' loop
    d := pg_get_functiondef(p.fn);
    d := regexp_replace(d, '\n[ \t]*if [^;\n]+ then perform public\.recompute_(touched|user_progress)\([^;\n]*\); end if;', '', 'g');
    d := regexp_replace(d, '\n[ \t]*perform public\.recompute_(touched|user_progress)\([^;\n]*\);', '', 'g');
    if d ~ 'recompute_(touched|user_progress)' then raise exception '% still works out progress, look at this step again', p.fn; end if;
    execute d;
  end loop;
end $do$;
drop function public.recompute_my_progress();
drop function public.recompute_touched(bigint[], bigint);
drop function public.recompute_user_progress(uuid);
drop function public.profile_stat_frames(uuid, integer);
drop table public.user_list_progress;

-- 2. Two empty tables and eight columns from before there was an app.
drop table public.user_stat_cache, public.entity_log_counts;
alter table public.lists drop column filter_def, drop column edition_year, drop column cover_image;
alter table public.entities drop column image_attribution;
alter table public.entity_types drop column field_schema, drop column allowed_modes, drop column default_mode;
alter table public.catalogues drop column stat_config;

-- 3. What a list brought along to be looked at is kept in short once it is live for a month: which things, and what was answered,
-- so that a next version still knows. Undo needs the rest, so that works for a month. Called when a list comes in or goes live.
alter table public.list_drafts add column shortened_at timestamptz;
create function public.shorten_drafts() returns int language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  update public.list_drafts d set shortened_at = now() from public.catalogue_edits e
    where e.id = d.edit_id and d.status = 'live' and d.shortened_at is null and e.created_at < now() - interval '30 days';
  select array_agg(id) into v_ids from public.list_drafts where shortened_at = now();
  if v_ids is null then return 0; end if;
  update public.list_draft_things set place = '', what = '', countries = '{}', aliases = '{}', attributes = '{}', fields = '{}', before = null
    where draft_id = any (v_ids) and done;
  return cardinality(v_ids);
end $$;
revoke all on function public.shorten_drafts() from public, anon, authenticated;
select pg_temp.put_in('public.admin_draft_step(bigint, integer)', 'update public.list_drafts set status = ''live'', edit_id = coalesce(v_edit, edit_id) where id = p_id;',
  'update public.list_drafts set status = ''live'', edit_id = coalesce(v_edit, edit_id) where id = p_id;
      perform public.shorten_drafts();');
select pg_temp.put_in('public.admin_draft_start(bigint, boolean)', 'if d.status not in (''live'', ''going'') then raise exception ''This was undone already''; end if;',
  'if d.status not in (''live'', ''going'') then raise exception ''This was undone already''; end if;
    if d.shortened_at is not null then raise exception ''This is live for more than a month and can''''t be undone any more''; end if;');
select pg_temp.put_in('public.admin_draft(bigint)', '''edit'', d.edit_id::text,', '''edit'', d.edit_id::text, ''fixed'', d.shortened_at is not null,');
