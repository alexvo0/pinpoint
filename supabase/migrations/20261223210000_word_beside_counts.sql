-- The word beside a count says what a tick means: "7 of 1,132 visited" (Alex, 23 Dec 2026: "Only the Word for now").
-- Empty: the app's own word for that category (countWord() in src/lib/categories.ts).
set lock_timeout = '8s';

alter table public.entity_types add column counted text;
comment on column public.entity_types.counted is 'The word beside a count, as in "7 of 98 seen". Empty: the word in the app.';

-- The back-end reads and writes it like the other words of a category.
do $$
declare d text; a text; b text; f text;
begin
  for f, a, b in values
    ('public.category_fields(integer)', '''logged'', t.status_labels ->> ''logged'',', '''counted'', t.counted, ''logged'', t.status_labels ->> ''logged'','),
    ('public.write_category_fields(integer,jsonb)', 'elsif k = ''icon'' then', 'elsif k = ''counted'' then update public.entity_types set counted = left(s, 20) where id = p_id;
    elsif k = ''icon'' then'),
    ('public.admin_save_category(text,jsonb)', 'when ''logged'' then', 'when ''counted'' then ''word beside a count'' when ''logged'' then')
  loop
    d := pg_get_functiondef(f::regprocedure);
    if strpos(d, a) = 0 then raise exception '% has changed', f; end if;
    execute replace(d, a, b);
  end loop;
end $$;

-- A new category for places starts with "visited".
do $$
declare d text := pg_get_functiondef('public.admin_new_category(text,boolean)'::regprocedure);
  a text := 'jsonb_build_object(''name'', p_name,';
begin
  if strpos(d, a) = 0 then raise exception 'admin_new_category has changed'; end if;
  execute replace(d, a, a || ' ''counted'', case when p_place then ''visited'' end,');
end $$;

-- "Been here" also fits driving up a climb by car, and "Driven" is wrong for a passenger. Words changed by hand stay.
update public.entity_types set status_labels = '{"logged":"Climbed","wishlisted":"Want to climb"}'
  where key = 'climb' and status_labels @> '{"logged":"Been here","wishlisted":"Want to go"}';
update public.entity_types set status_labels = jsonb_set(status_labels, '{logged}', '"Been in"')
  where key = 'car' and status_labels ->> 'logged' = 'Driven';
