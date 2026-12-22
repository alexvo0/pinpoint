-- The parts of Supabase that the migrations rely on, for a plain Postgres test database.
create schema extensions;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql immutable as 'select string_to_array(name, ''/'')';
-- Roles belong to the whole server and test files run side by side, so another file may make them at the same moment.
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    begin
      execute format('create role %I', r);
    exception when duplicate_object or unique_violation then null;
    end;
  end loop;
end $$;
