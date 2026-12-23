# Working on Pinpoint

Read AGENTS.md first: this is Next.js 16, check `node_modules/next/dist/docs/` before writing Next code. `middleware` is now `proxy` (`src/proxy.ts`), and `cookies()` is async.

## Data-model rules (do not break these)

- A log points at an **entity**, never at a list. Never add `list_id` to `logs`. Which lists a log moves is derived: `logs -> containment_closure -> list_members`.
- `containment_edges` is a DAG (many parents, kinds: component, geographic, organisational, taxonomic, temporal). `containment_closure` holds every ancestor per kind plus a depth-0 self row (kind geographic) for every entity.
- Roll-ups always use `COUNT(DISTINCT entity_id)`, so a place reached by two paths counts once.
- Deduplicate on `(source, natural_key)`, never on names. Strip UNESCO `bis`/`ter` suffixes from reference numbers before matching.
- UNESCO serial properties: parent has no location edges; components link with `component` edges. Components never sit in the main World Heritage list: `select * from check_whs_parent_only()` must return zero rows.
- After any catalogue sync, run `rebuild_containment_closure()` then `refresh_list_member_places()` (which also fills `list_place_counts`, the per-list place counts behind the part chips), then recompute progress once per affected user (batch, not per row). Part filters read `list_member_places`, never the closure, so a chip's count and its page agree.
- Logs resolve through live merges (`entity_merges` where `unmerged_at is null`).
- Theme > category > list > entity. A category is a row in `entity_types` (in the app always say "category", never "topic", "kind" or "type"); a type with `shown_under_id` set is not a category of its own but shows under that one (McDonald's under Restaurants). Themes are for browsing only and never touch counts or progress. A category's themes are in `entity_type_themes` (seed: `supabase/seed/entity_type_themes.sql`); `list_themes` holds exceptions for single lists. Read a list's themes from the view `list_browse_themes`.
- Categories are edited on `/admin/categories`. A category's `key` never changes and is what code, imports and seeds use; name, plural, words, icon, colour, themes and log details are data. Show a name or icon through `src/lib/categories.ts` (`setCategories()` fills it from the database, the map in the file is the fallback). A merged category keeps its row with `merged_into_id`: leave those out of any choice. Those in `fixed_categories()` can't be merged away. The three category seeds only fill what is empty, so they never undo work done in the back-end.
- bigint ids go to the client as strings.
- Ticks through another log (Amsterdam, because of its stadium) are teal with a link icon; violet is only for what the person ticked. The reason comes from `my_list_page()` (`via`) and `my_through()`, from the person's own logs only, and is never shown to others. Unticking one is a row in `list_tick_exceptions`: on that list only, no log is deleted, and logging the thing itself clears it (trigger). Every function that counts per list must apply it. `tick_explained` remembers that the one-time line was seen.
- Log fields: every field lives in `log_field_defs` (the register; its doc is the single record, so add a field there first). Switches per type are in `entity_type_log_fields` (seed: `supabase/seed/entity_type_log_fields.sql`), per list in `list_log_fields`. A form = core (status, visibility) + type fields + union of the fields of its lists that the person follows or made (somebody else's list never adds a question). Repeat visits are separate logs on `repeatable` types, never a count field.
- Edits by hand win over imports. `entities.overrides` holds each field changed in the back-end with the source's own value (keys: name, place, countries, aliases, `a.<attribute>`); a loader skips those fields and only refreshes the value kept there. Things taken off a list stay as `list_members.excluded`, and `lists.order_locked` keeps a hand-made order. Any new loader must follow this.
- Who made a list: `owner_id` or `maker_org_id` (both empty = Pinpoint). `based_on_*` names the list it follows (seed: `supabase/seed/list_makers.sql`), which says nothing about approval. The mark is worked out by `markOf()` in `src/lib/list-mark.ts`, never stored: `org_approved_at` gold, no owner and no `maker_org_id` purple, `review_state` approved white, else grey. Marks show in Explore, search and on the list; lists that are not public have none. Triggers send an approved list back to `waiting` when its maker changes it, and clear `org_approved_at` on any edit.
- A thing with status `draft` belongs to a list that is not live yet and is hidden from the app.
- Pictures of things: one `entity_images` row per entity (photo, outline or shape) plus our own copies in the public `entity-images` bucket, never a hotlink. Every row carries its source, author and licence, and the credit shows when someone opens the picture large. No NC or ND licences. No row means the category icon, and most things have none: only things on short, well-known lists or that someone logged get a photo. Lists never get one, so list queries never join this table.
- Log photos: `log_photos` rows plus the private `log-photos` bucket, files under `<user id>/`.
- Maps: `ListMap` draws a still map on the server; `MapExplorer` (`src/components/map/`) replaces it with MapLibre once it is on screen, loaded apart from the page. Lists up to 4,000 places come whole, longer ones per view as groups. Country shapes are ours (`scripts/world/build-detail.mjs`); water, streets and names come from OpenFreeMap from zoom 4, and its credit must stay visible.

## Security

- RLS is on for every table. Catalogue tables are public read; logs, profiles and progress follow `profile_public` and log `visibility`.
- Maintenance functions are `security definer` and only the service role may run them. Besides `is_admin()`, `suggest()` and the `admin_*` functions, only `recompute_my_progress()`, `profile_stat_frames()`, `list_progress_hidden()`, `list_follower_counts()`, `profile_page()`, `set_friend()`, `my_friends()`, `my_friends_lists()` and `compare_list()` (definer) are callable from the app; the app reads its own state through the invoker functions `my_lists_progress_in_parts()` (counts everywhere follow the person's chosen part), `search_things()` (accent-insensitive search), `my_list_page()` (one sorted, filtered page of a list as JSON; never load a whole list into the app), `my_list_points()` (points of the still map that comes with the page, grouped when there are many), `my_list_map()` and `my_list_things()` (the map you can move, per view, and its pop-up), `my_through()`, `my_logs_page()` and `list_parts()`. Never read a whole list through a plain select or a set-returning RPC: PostgREST stops at 1,000 rows.
- Following a list is a row in `list_follows` (Home shows these, in `position` order).
- What others see of a person goes through `profile_page()` (definer) only: counts and pinned lists, plus all followed lists when `profiles.show_lists` is on (off by default). It counts without private logs and logs on `draft` things, applies `list_tick_exceptions` and never shows a list with `progress_hidden` or one that isn't public. The policies on follows, progress and public logs ask for `show_lists` too. The diary and For later read `my_logs_page()`; pins are written by `set_my_pins()`.
- Friends: `friendships` has one row per pair and nobody reads it directly. Asking and answering go through `set_friend()`; somebody who got a "no" keeps seeing "asked". Friends see all lists on `profile_page()` and compare a list through `compare_list()`, never private logs, hidden or private lists; no policy on another table opens for friends.
- Profile photos: `profiles.avatar_url` holds the path of a file in the public `avatars` bucket, under `<user id>/`. Show it through `photoUrl()`, which ignores addresses from elsewhere (Google fills one in at sign-up). `user_list_settings.badge_asked`: the badge of that finished list was offered and closed.
- `user_list_settings` holds per-person list choices: `part_id` (the continent or country of a list that counts for them, on the list, Home and profile), `progress_hidden` (progress on that list is visible to its owner only) and `pin_position` 1-8 (lists pinned to the profile; finished ones show as badges, the rest as rings). Policies check hidden lists through `list_progress_hidden()`, because RLS hides other people's hidden rows.
- The back-end is `/admin`, for profiles with `role = 'admin'` (set by hand in the database, never from the app). Catalogue tables have no write policies and no write grants. Every edit goes through an `admin_*` function (definer) that starts with `require_admin()`, writes `catalogue_edits` (history and undo) and calls `refresh_entities()` and `recompute_touched()`. New functions get execute for everyone by default on Supabase: revoke it, then grant.
- Suggested edits go in through `suggest()` only; people read their own rows in `suggestions`. A suggestion about one detail of a thing is kind `fact` with that detail in `field` (a key of `entity_fields()`, or `photo`). The details and their labels per category live in `src/lib/facts.ts`, for the app and the back-end alike: add a new attribute there.
- Read the countries of a thing with `thing_countries()`: a World Heritage Site with parts has none of its own, they follow from its parts.
- People may update only these profile columns: username, display_name, avatar_url, bio, profile_public, show_lists, updated_at.
- The Supabase secret key is server-only. Never import it in client components and never commit it.

## Naming

"Pinpoint" is a working name. Use `APP_NAME` and `SITE_URL` from `src/lib/site.ts`; never hard-code the name or domain.

## Database changes

New SQL goes in `supabase/migrations/<timestamp>_<name>.sql` and is applied by `.github/workflows/migrate.yml`: a pull request gets a dry run against the live database (rolled back), merging to main applies it, one transaction per file. A file counts as applied when its `<name>` is in `supabase_migrations.schema_migrations`, so every name must be new; the date only sets the order. A production build on Vercel first waits until the database has every migration of its commit (`scripts/db/wait-for-migrations.mjs`, through `pending_migrations()`, callable by anyone) and fails after 8 minutes, so the old app stays live when a migration fails. Don't apply migrations by hand any more, so the merge stays the approval.

## Deploys

Vercel builds only `main` (`git.deploymentEnabled` in `vercel.json`), because the free plan allows a limited number of deployments a day. A branch whose name ends in `-preview` still gets a preview; use one only when Alex needs to see a change before merging. Bundle pushes.

## Checks before pushing

`npm run lint && npm run typecheck && npm run build`
