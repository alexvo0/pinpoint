#!/usr/bin/env bash
# Makes the database at DATABASE_URL (a new, empty one on this computer) like the live one before this pull request:
# the migrations of main, and the catalogue out of the folder made by catalogue-copy.mts.
#   scripts/db/trial-database.sh <folder> <commit of main>
set -euo pipefail
cd "$(dirname "$0")/../.."
FOLDER="$1"; MAIN="$2"
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 --no-psqlrc)
"${PSQL[@]}" -f scripts/import/test/setup.sql
"${PSQL[@]}" -c "create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text, name text)"
for f in $(git ls-tree -r --name-only "$MAIN" supabase/migrations | grep '\.sql$' | sort); do
  # The one-off data move used Supabase's http extension, which plain Postgres does not have.
  git show "$MAIN:$f" | sed -E '/^create extension .*\bhttp\b/d' | "${PSQL[@]}" -1 >/dev/null 2>/tmp/trial.err || { echo "$f" >&2; cat /tmp/trial.err >&2; exit 1; }
  name="$(basename "$f" .sql)"
  echo "insert into supabase_migrations.schema_migrations values ('${name%%_*}', '${name#*_}');"
done | "${PSQL[@]}"
node scripts/db/catalogue-copy.mts fill "$FOLDER"
