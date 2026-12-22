-- Temporary staging for the one-off move from the prototype. Not exposed through the API; dropped after the move.
create extension if not exists http with schema extensions;
create schema if not exists import_tmp;
revoke all on schema import_tmp from public, anon, authenticated;
create table import_tmp.raw (id int primary key default 1, payload jsonb not null, fetched_at timestamptz default now());
