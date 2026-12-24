set lock_timeout = '8s';
-- Links to pictures on other sites, left from the first version of the app: 1,122 of World Heritage Sites and 197 flags
-- of countries. Nothing reads them: pictures are our own copies (entity_images) and flags are files of the app.
alter table public.entities drop column image_url;
