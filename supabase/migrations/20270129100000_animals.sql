-- Birds became Animals (Alex renamed it, 30 Dec 2026): one catalogue of every animal people look out for. Which sort it is
-- becomes a part, so somebody can still follow only Birds, or Butterflies. An animal can be in two: a shark is a fish too.
-- Light: only the Big Five get the fact here, the others with the update that waits in the back-end.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- Every sort is named, so it can be followed though the catalogue is long (can_track_type()).
insert into public.category_facts (entity_type_id, key, own_name, many, follow_only)
  select id, 'animal_groups', '{}', true, array['birds', 'mammals', 'reptiles', 'amphibians', 'fish', 'insects', 'butterflies', 'dragonflies', 'whales and dolphins', 'sharks and rays', 'spiders and scorpions', 'sea creatures']
  from public.entity_types where key = 'animal' on conflict do nothing;

-- One that somebody adds out of our own file is in its parts too. Only answers we know.
select pg_temp.put_in('public.named_thing(bigint,jsonb,int)', $a$'latin_name', nullif(left(trim(p_item ->> 'latin'), 100), ''))$a$,
  $a$'latin_name', nullif(left(trim(p_item ->> 'latin'), 100), ''),
    'animal_groups', (select jsonb_agg(g order by n) from jsonb_array_elements_text(case when jsonb_typeof(p_item -> 'groups') = 'array' then p_item -> 'groups' else '[]' end) with ordinality x(g, n)
      where exists (select 1 from public.category_facts f where f.entity_type_id = p_type and f.key = 'animal_groups' and lower(g) = any (f.follow_only))))$a$);

-- Its address says what it is now. The lists that wait to become a part of it name it by that address.
update public.lists set slug = 'animals', icon = nullif(icon, 'Bird') where slug = 'birds' and name = 'Animals' and is_official and owner_id is null and not exists (select 1 from public.lists where slug = 'animals');
update public.list_drafts set about = about || '{"part_of": "animals"}' where status in ('waiting', 'removed') and about ->> 'part_of' = 'birds' and exists (select 1 from public.lists where slug = 'animals');
update public.list_drafts set about = jsonb_set(about, '{check,part_of}', '"animals"') where status in ('waiting', 'removed') and about -> 'check' ->> 'part_of' = 'birds' and exists (select 1 from public.lists where slug = 'animals');

-- An update of a list says nothing about things we had already, so the Big Five hear here what they are.
update public.entities e set attributes = e.attributes || jsonb_build_object('animal_groups', '["Mammals"]'::jsonb, 'latin_name', x.latin)
  from (values ('Q140', 'Panthera leo'), ('Q160042', 'Syncerus caffer'), ('Q36557', 'Loxodonta africana'), ('Q95036', 'Diceros bicornis'), ('Q39153', 'Panthera pardus')) x(key, latin)
  where e.source = 'wikidata' and e.natural_key = x.key and not e.attributes ? 'animal_groups';

-- What was on it before the update is birds, but for the Dutch Big Five. Set here, so nobody has to look through 2,714 changes that all say "Birds".
discard plans;
update public.entities e set attributes = e.attributes || case when e.natural_key in ('Q79794', 'Q122069', 'Q58697', 'Q181191', 'Q25587') then '{"animal_groups": ["Mammals"]}'::jsonb else '{"animal_groups": ["Birds"]}' end
  from public.list_members m join public.lists l on l.id = m.list_id and l.slug = 'animals'
  where e.id = m.entity_id and e.source = 'wikidata' and e.entity_type_id = (select id from public.entity_types where key = 'animal') and not e.attributes ? 'animal_groups'
    -- Snails, worms and the like are in no sort, and no birds.
    and e.natural_key not in ('Q206070', 'Q245314', 'Q210959', 'Q131757', 'Q27935', 'Q693000', 'Q114893', 'Q427854', 'Q22019793', 'Q1300629', 'Q133568', 'Q26908', 'Q5175068', 'Q932364', 'Q1133124', 'Q21113', 'Q854808', 'Q911251');

-- One that came in with its sort before today (a part of it that went live first) was in no part yet.
select public.refresh_types(array(select e.id from public.entities e where e.entity_type_id = (select id from public.entity_types where key = 'animal') and e.attributes ? 'animal_groups'
  and not exists (select 1 from public.list_member_places p join public.category_types t on t.id = p.place_id and t.key = 'animal_groups' where p.entity_id = e.id)));
