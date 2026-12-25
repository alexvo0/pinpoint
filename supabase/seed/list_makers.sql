-- Whose list each of our lists follows, by catalogue key. All of them are made by Pinpoint (no owner_id, no
-- maker_org_id). Following an organisation's list says nothing about its approval: org_approved_at stays empty.
-- Run after the back_end migration and after loading a new list. Fills only empty lists, so edits made in the
-- back-end stay.
insert into public.organisations (name, website) values
  ('UNESCO', 'https://whc.unesco.org/'),
  ('The 50', 'https://www.the50.com/'),
  ('MICHELIN Guide', 'https://guide.michelin.com/'),
  ('Academy of Motion Picture Arts and Sciences', 'https://www.oscars.org/'),
  ('Booker Prize Foundation', 'https://thebookerprizes.com/'),
  ('Women''s Prize Trust', 'https://womensprize.com/'),
  ('The Pulitzer Prizes', 'https://www.pulitzer.org/'),
  ('Symosportandculture', 'https://www.instagram.com/symosportandculture/')
on conflict (lower(name)) do nothing;

with s(catalogue_key, org, note, url) as (values
  ('unesco',              'UNESCO',         'World Heritage List',                            'https://whc.unesco.org/en/list/'),
  ('restaurants',         'The 50',         'The 50 Best Restaurants 2026',                   'https://www.the50.com/'),
  ('michelin_three_star', 'MICHELIN Guide', 'restaurants with three stars',                   'https://guide.michelin.com/'),
  ('best_picture',         'Academy of Motion Picture Arts and Sciences', 'Academy Award for Best Picture', 'https://www.oscars.org/'),
  ('booker_prize',         'Booker Prize Foundation', 'winners of the Booker Prize',               'https://thebookerprizes.com/'),
  ('international_booker', 'Booker Prize Foundation', 'winners of the International Booker Prize', 'https://thebookerprizes.com/'),
  ('womens_prize_fiction', 'Women''s Prize Trust',    'winners of the Women''s Prize for Fiction', 'https://womensprize.com/'),
  ('pulitzer_fiction',     'The Pulitzer Prizes',     'winners of the Prize for Fiction',          'https://www.pulitzer.org/'),
  ('modern_season',        'Symosportandculture',     '50 events of the modern season',            'https://www.instagram.com/p/Dbak-FXM9NB/'),
  ('countries',           null,             'UN member states, plus Vatican City, Palestine, Taiwan and Kosovo', null),
  ('wonders',             null,             'The seven ancient wonders and the New7Wonders vote', null)
)
-- The lists inside World Heritage (one per serial site) share its catalogue, so they follow UNESCO too.
update public.lists l
set based_on_org_id = o.id, based_on_note = s.note, based_on_url = s.url
from s
join public.catalogues c on c.key = s.catalogue_key
left join public.organisations o on o.name = s.org
where l.catalogue_id = c.id and l.is_official and l.owner_id is null
  and l.based_on_org_id is null and l.based_on_note is null and l.based_on_url is null;
