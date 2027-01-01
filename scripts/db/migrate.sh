#!/usr/bin/env bash
# Applies the files in supabase/migrations that the live database doesn't have yet, oldest name first.
#   scripts/db/migrate.sh --apply   apply each pending file in its own transaction and record it: on main, and for a pull
#                                   request on a throwaway copy (.github/workflows/trial.yml)
#   scripts/db/migrate.sh --check   try each pending file inside a transaction and roll it back; not for the live database
#
# A file counts as applied when its name without the leading digits (20261222190000_profile.sql -> profile)
# is a name in supabase_migrations.schema_migrations. Names, not versions, because migrations applied through the
# Supabase connector got their own version numbers. So never reuse a name; the check below refuses duplicates.
# Order of dates doesn't matter. Each file runs in one transaction together with its record, so a failed file
# changes nothing and stops the run; later files wait for the next run.
set -euo pipefail

MODE="${1:-}"
if [[ "$MODE" != "--check" && "$MODE" != "--apply" ]]; then
  echo "usage: $0 --check | --apply" >&2; exit 2
fi
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "::error::Add the repository secret DATABASE_URL (Supabase, Connect, Session pooler)."; exit 1
fi

cd "$(dirname "$0")/../.."
DIR=supabase/migrations
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 --no-psqlrc)

# Starts every transaction. A load of catalogues holds many rows for minutes, so first wait for it, holding nothing
# ourselves. After that give up on a table within seconds: while we wait for one, everybody who only reads it waits behind us.
START="begin;
set local statement_timeout = 0;
set local lock_timeout = '6min';
do \$\$ begin perform pg_advisory_xact_lock(hashtext('catalogue-import')); end \$\$;
set local statement_timeout = '5min';
set local lock_timeout = '3s';"

# Runs the SQL on stdin, one transaction. When something else holds a table, the lock runs out and everything rolls back:
# wait and try again. Any other error stops at once. Together this stays below the 8 minutes a production build waits.
run() {
  local sql out; sql="$(cat)"; out="$(mktemp)"
  while true; do
    if "${PSQL[@]}" <<<"$sql" 2>&1 | tee "$out"; then return 0; fi
    if ! grep -q "due to lock timeout" "$out" || (( SECONDS > ${LOCK_GIVE_UP:-390} )); then return 1; fi
    echo "Something else is using these tables. Trying again in ${LOCK_PAUSE:-15} seconds"; sleep "${LOCK_PAUSE:-15}"
  done
}

dupes="$(ls "$DIR"/*.sql | xargs -n1 basename | sed -E 's/^[0-9]+_//; s/\.sql$//' | sort | uniq -d)"
if [[ -n "$dupes" ]]; then
  echo "::error::Two migration files share a name: $dupes. Rename one."; exit 1
fi

applied_names="$("${PSQL[@]}" -At -c "select name from supabase_migrations.schema_migrations where name is not null")"

pending=()
for f in $(ls "$DIR"/*.sql | sort); do
  label="$(basename "$f" .sql)"; label="${label#*_}"
  if grep -qxF "$label" <<<"$applied_names"; then continue; fi
  pending+=("$f")
done

if [[ ${#pending[@]} -eq 0 ]]; then
  echo "Nothing to apply: the database has every migration."; exit 0
fi

echo "To apply, in this order:"; printf '  %s\n' "${pending[@]}"

if [[ "$MODE" == "--check" ]]; then
  # All pending files together, in order, then rolled back, so a file may use what an earlier one makes.
  { echo "$START"
    for f in "${pending[@]}"; do echo "\\echo Trying $(basename "$f")"; cat "$f"; echo; done
    echo "rollback;"; } | run
  echo "All pending migrations ran and were rolled back."
  exit 0
fi

for f in "${pending[@]}"; do
  name="$(basename "$f" .sql)"
  label="${name#*_}"
  version="$(date -u +%Y%m%d%H%M%S)"; sleep 1; from=$SECONDS
  echo "Applying $name…"
  { echo "$START"; cat "$f"; echo
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$label');"
    echo "commit;"; } | run
  took=$((SECONDS - from)); echo "  done in $took seconds"
  # The live database is a few times slower than the machine of a workflow, and people wait for a table that is being changed.
  # So on the copy of a pull request (TOO_LONG) that is an error: 6 seconds there were more than five minutes live, and the
  # new version of the app never got there (30 Dec 2026).
  if (( took >= 5 )); then
    echo "::${TOO_LONG:-warning}::$name took $took seconds. Make it lighter, or do the work in small steps after the merge."
    if [[ "${TOO_LONG:-}" == error ]]; then exit 1; fi
  fi
done
