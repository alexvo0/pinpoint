-- Merges are catalogue data: every list function joins them as the caller, so everyone may read them.
create policy "merges are public" on public.entity_merges for select to anon, authenticated using (true);
grant select on public.entity_merges to anon, authenticated;
