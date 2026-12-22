#!/usr/bin/env bash
# Applies the files in supabase/migrations that the live database doesn't have yet, oldest name first.
#   scripts/db/migrate.sh --check   try each pending file inside a transaction and roll it back (pull requests)
#   scripts/db/migrate.sh --apply   apply each pending file in its own transaction and record it (main)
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
  { echo "begin;"; echo "set local lock_timeout = '10s';"; echo "set local statement_timeout = '5min';"
    for f in "${pending[@]}"; do echo "\\echo Trying $(basename "$f")"; cat "$f"; echo; done
    echo "rollback;"; } | "${PSQL[@]}"
  echo "All pending migrations ran and were rolled back."
  exit 0
fi

for f in "${pending[@]}"; do
  name="$(basename "$f" .sql)"
  label="${name#*_}"
  version="$(date -u +%Y%m%d%H%M%S)"; sleep 1
  echo "Applying $name…"
  { echo "begin;"; echo "set local lock_timeout = '10s';"; echo "set local statement_timeout = '5min';"; cat "$f"; echo
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$label');"
    echo "commit;"; } | "${PSQL[@]}"
  echo "  done"
done
