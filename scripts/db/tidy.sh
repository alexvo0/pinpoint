#!/usr/bin/env bash
# Rebuilds the indexes of the largest tables, which grow each time a load or a new list rewrites rows and never shrink by
# themselves. Everybody can keep reading and writing meanwhile. It reads those tables whole, so run it by hand after something
# large and never on a timer: .github/workflows/tidy.yml.
# A new index is built beside the old one, so it goes one at a time, the smallest first, and leaves out what would bring the
# database above MAX_MB: the free plan stops at 500.
set -euo pipefail
if [[ -z "${DATABASE_URL:-}" ]]; then echo "::error::Add the repository secret DATABASE_URL (Supabase, Connect, Session pooler)."; exit 1; fi

TABLES="containment_closure containment_edges list_member_places list_members list_place_counts entities entity_aliases"
MAX_MB="${MAX_MB:-475}"
SIZE="select pg_size_pretty(pg_database_size(current_database()))"
INDEXES="select format('%I.%I', n.nspname, c.relname) from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
  where i.indrelid = any (string_to_array('public.${TABLES// / public.}', ' ')::regclass[]) and i.indisvalid order by pg_relation_size(c.oid), 1"
echo "Before: $(psql "$DATABASE_URL" -X -At -c "$SIZE")"
{
  echo "\\set ON_ERROR_STOP on"
  echo "set statement_timeout = 0; set lock_timeout = '2min';"
  # Not while a load writes these tables, and a load waits for us.
  echo "\\o /dev/null"
  echo "select pg_advisory_lock(hashtext('catalogue-import'));"
  echo "\\o"
  # A rebuild that was cut off leaves its half behind.
  echo "select format('drop index concurrently if exists %s', i.indexrelid::regclass) from pg_index i join pg_class c on c.oid = i.indexrelid where not i.indisvalid and c.relname ~ '_ccnew[0-9]*\$' \\gexec"
  for t in $TABLES; do echo "\\echo $t"; echo "vacuum (analyze) public.$t;"; done
  while read -r i; do
    echo "select pg_database_size(current_database()) + pg_relation_size('$i') <= $MAX_MB * 1048576::bigint as fits, pg_size_pretty(pg_relation_size('$i')) as old \\gset"
    echo "\\if :fits"
    echo "reindex index concurrently $i;"
    echo "select '$i: ' || :'old' || ' to ' || pg_size_pretty(pg_relation_size('$i')) as line \\gset"
    echo "\\else"
    echo "\\set line '::warning::No room for $i (' :old '), left as it is'"
    echo "\\endif"
    echo "\\echo :line"
  done < <(psql "$DATABASE_URL" -X -At -c "$INDEXES")
  # Rows of lists that went live are removed after a week (shorten_drafts()), and only this gives their room back. Just the
  # back-end reads this table, so a moment without it is fine; when somebody is busy there it is for the next time.
  echo "\\set ON_ERROR_STOP off"
  echo "set lock_timeout = '5s';"
  echo "vacuum (full, analyze) public.list_draft_things;"
} | psql "$DATABASE_URL" -X -q
echo "After: $(psql "$DATABASE_URL" -X -At -c "$SIZE")"
