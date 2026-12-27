#!/usr/bin/env bash
# Rebuilds the indexes of the largest tables, which grow each time a load or a new list rewrites rows and never shrink by
# themselves. Everybody can keep reading and writing meanwhile. It reads those tables whole, so run it by hand after something
# large and never on a timer: .github/workflows/tidy.yml.
set -euo pipefail
if [[ -z "${DATABASE_URL:-}" ]]; then echo "::error::Add the repository secret DATABASE_URL (Supabase, Connect, Session pooler)."; exit 1; fi

TABLES="containment_closure containment_edges list_member_places list_members entities entity_aliases"
SIZE="select pg_size_pretty(pg_database_size(current_database()))"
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
  for t in $TABLES; do echo "\\echo $t"; echo "vacuum (analyze) public.$t;"; echo "reindex table concurrently public.$t;"; done
} | psql "$DATABASE_URL" -X -q
echo "After: $(psql "$DATABASE_URL" -X -At -c "$SIZE")"
