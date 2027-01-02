/** One table in a copy. */
export type Table = {
  name: string;
  /** Which rows go in the copy, as a condition on `t`. Without it: all of them. */
  rows?: string;
  /** Whose row it is, as an expression on `t`. Without it the row belongs to the back-end. */
  owner?: string;
  /** Put back without triggers, which would treat it as something that happens now (a new follower, a new account). */
  quiet?: boolean;
  /** Only ever put back when it is gone, never changed back. */
  neverChanged?: boolean;
  /** What must still be there, on `t`, where no foreign key says it. */
  needs?: string;
};

// What people added themselves, on indexes, so that a copy never reads the whole catalogue.
const ADDED = "select id from public.entities where created_by is not null";
const THEIR_LISTS = "select id from public.lists where owner_id is not null or left_at is not null";
const logOwner = "(select l.user_id from public.logs l where l.id = t.log_id)";
const listOwner = "(select l.owner_id from public.lists l where l.id = t.list_id)";
const addedBy = (column: string) => `(select e.created_by from public.entities e where e.id = t.${column})`;

/**
 * What only exists in our database: everything of people, and what was decided by hand in the back-end.
 * In the order it is put back, so a row comes after what it points at.
 */
export const COPIED: Table[] = [
  { name: "auth.users", owner: "t.id", quiet: true, neverChanged: true },
  { name: "auth.identities", owner: "t.user_id", quiet: true, neverChanged: true },
  { name: "public.profiles", owner: "t.id" },
  { name: "public.entities", rows: "t.created_by is not null", owner: "t.created_by" },
  { name: "public.entity_aliases", rows: `t.entity_id in (${ADDED})`, owner: addedBy("entity_id") },
  { name: "public.containment_edges", rows: `t.child_id in (${ADDED})`, owner: addedBy("child_id") },
  { name: "public.entity_locations", rows: `t.entity_id in (${ADDED})`, owner: addedBy("entity_id") },
  { name: "public.lists", rows: "t.owner_id is not null or t.left_at is not null", owner: "t.owner_id", quiet: true },
  // What somebody added to a list of ours and still waits for a yes is theirs too.
  { name: "public.list_members", rows: `t.list_id in (${THEIR_LISTS}) or (t.list_id, t.entity_id) in (select list_id, entity_id from public.list_waiting)`, owner: `coalesce(${listOwner}, ${addedBy("entity_id")})` },
  { name: "public.list_waiting", owner: "t.user_id" },
  { name: "public.list_themes", rows: `t.list_id in (${THEIR_LISTS})`, owner: listOwner },
  { name: "public.list_log_fields", rows: `t.list_id in (${THEIR_LISTS})`, owner: listOwner },
  { name: "public.list_photos", owner: "t.user_id" },
  { name: "public.old_usernames", owner: "t.user_id" },
  { name: "public.list_addresses", owner: "t.owner_id" },
  { name: "public.list_links", owner: listOwner },
  { name: "public.list_people", owner: "t.user_id" },
  { name: "public.list_ideas", owner: "t.user_id" },
  { name: "public.list_changes", owner: "t.user_id" },
  { name: "public.list_looked", owner: listOwner },
  { name: "public.list_copies", owner: listOwner },
  { name: "public.list_added", owner: "t.user_id" },
  { name: "public.logs", owner: "t.user_id" },
  { name: "public.log_companions", owner: logOwner },
  { name: "public.log_photos", owner: logOwner },
  { name: "public.log_prices", owner: logOwner },
  { name: "public.sent_logs", owner: "t.user_id" },
  { name: "public.way_ticks", owner: "t.user_id" },
  { name: "public.way_photos", owner: "t.user_id" },
  // After the logs: a log clears the exceptions of the thing it is about.
  { name: "public.list_tick_exceptions", owner: "t.user_id" },
  { name: "public.list_follows", owner: "t.user_id", quiet: true },
  {
    name: "public.list_part_choices", owner: "t.user_id",
    needs: "exists (select 1 from public.entities e where e.id = t.part_id) or exists (select 1 from public.category_types c where c.id = t.part_id)",
  },
  { name: "public.finished_lists", owner: "t.user_id", quiet: true },
  { name: "public.list_fact_pins", owner: "t.user_id" },
  { name: "public.user_list_settings", owner: "t.user_id" },
  { name: "public.user_themes", owner: "t.user_id" },
  { name: "public.profile_places", owner: "t.user_id" },
  { name: "public.profile_layouts", owner: "t.user_id" },
  { name: "public.home_layouts", owner: "t.user_id" },
  { name: "public.friendships", owner: "t.asker" },
  { name: "public.friend_links", owner: "t.user_id" },
  { name: "public.kept_apart", owner: "t.user_id" },
  { name: "public.tick_explained", owner: "t.user_id" },
  { name: "public.notices", owner: "t.user_id" },
  { name: "public.entity_images", rows: "t.by_hand" },
  { name: "public.catalogue_edits" },
  { name: "public.entity_merges" },
  { name: "public.double_pairs" },
  { name: "public.log_answers_settled" },
  { name: "public.log_choice_names" },
  { name: "public.list_searches" },
  { name: "public.suggestions", owner: "t.user_id" },
];

/** Not in a copy, with the reason. A new table goes in one of the two; a test fails until it does. */
export const LEFT_OUT: Record<string, string[]> = {
  "the catalogue, which comes from the imports, the seeds and the migrations": [
    "catalogues", "category_facts", "category_types", "currency_rates", "detail_answers", "entity_type_log_fields", "entity_type_themes", "entity_types",
    "name_counts", "known_things", "list_well_known", "log_choice_things", "log_choices", "list_past", "log_field_defs", "organisations", "state_areas", "themes",
  ],
  "lists that wait in the back-end, handed in from a file": ["came_by_hand", "list_draft_pairs", "list_draft_things", "list_drafts"],
  "how the app is doing, which starts again by itself": ["health_counts", "health_days", "health_gaps", "health_pace", "health_slips"],
  "signs the names in our files; a new one goes with the next import of them": ["name_secret"],
  "how often a list was opened, kept for ninety days": ["list_days"],
  "small notes that come up again by themselves": ["first_steps", "first_profile", "list_photos_loose", "things_left"],
  "a list that was merged into another, for thirty days; the list itself is in the copies of before": ["list_merges"],
  "ticks somebody took off a whole list, for thirty days; they are in the copies of before": ["removed_ticks"],
  "what somebody kept on a list and took the log of, for thirty days, in case it comes back": ["list_had"],
  "what Undo needs right after an import, gone after a day, and what Wikidata said about a name": ["imports", "new_name_looks"],
  "searches that found nothing, gone after ninety days": ["missed_searches", "missed_secret"],
  "which things of a list stand in the files of the bucket shelves (scripts/shelves): only things nobody did anything with": ["shelves", "shelf_counts", "shelf_places"],
  "worked out from the rest": [
    "containment_closure", "list_member_places", "list_closed", "list_place_counts", "list_sizes", "list_types", "log_links",
  ],
};
