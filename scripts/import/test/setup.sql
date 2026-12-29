-- The parts of Supabase that the migrations rely on, for a plain Postgres test database.
create schema extensions;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text, metadata jsonb);
create function storage.foldername(name text) returns text[] language sql immutable as 'select string_to_array(name, ''/'')';
-- Test files run side by side on one server, so another one may create the roles at the same moment.
do $$ begin create role anon; exception when duplicate_object or unique_violation then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object or unique_violation then null; end $$;
do $$ begin create role service_role bypassrls; exception when duplicate_object or unique_violation then null; end $$;
