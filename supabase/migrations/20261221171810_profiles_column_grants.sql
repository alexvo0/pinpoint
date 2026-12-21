drop policy "own profile editable" on public.profiles;
create policy "own profile editable" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- People may edit these columns only; role stays server-controlled.
revoke update on public.profiles from anon, authenticated;
grant update (username, display_name, avatar_url, bio, profile_public, updated_at) on public.profiles to authenticated;
