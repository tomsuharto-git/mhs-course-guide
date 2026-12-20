#!/usr/bin/env bash
# Weekly backup of the MHS Course Guide Supabase project (free plan: no automatic backups).
#
# Needs in the environment (from 1Password via `op run`, see backup.env.tpl):
#   SUPABASE_DB_URL       postgres connection string. Use the pooler in SESSION mode (port 5432,
#                         not 6543): the direct host is IPv6-only and transaction mode breaks pg_dump.
#   SUPABASE_URL          https://<ref>.supabase.co
#   SUPABASE_SERVICE_KEY  secret key, used only to download photos
# Optional: BACKUP_ROOT (default ~/Backups/mhs-course-guide), KEEP (default 8), PGSSLMODE (default require).
#
# Output: <date>/schema.sql (reference only), data.sql (auth users + identities, then public),
# photos/, manifest.txt. To restore: apply the repo migrations to a fresh project, then run
# scripts/restore-supabase.sh. Secrets stay out of argv (see _common.sh).
# Requires libpq (`brew install libpq`), jq, curl.
set -euo pipefail

export PATH="/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/_common.sh
. "$here/_common.sh"

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is not set}"
: "${SUPABASE_URL:?SUPABASE_URL is not set}"
: "${SUPABASE_SERVICE_KEY:?SUPABASE_SERVICE_KEY is not set}"
for tool in pg_dump psql jq curl python3; do
  command -v "$tool" >/dev/null || { echo "missing tool: $tool (brew install libpq jq)" >&2; exit 1; }
done

BACKUP_ROOT="${BACKUP_ROOT:-$HOME/Backups/mhs-course-guide}"
KEEP="${KEEP:-8}"
[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || { echo "KEEP must be a positive integer" >&2; exit 1; }
BUCKET="child-photos"
SUPABASE_URL="${SUPABASE_URL%/}"
load_pg_env SUPABASE_DB_URL
unset SUPABASE_DB_URL

mkdir -p "$BACKUP_ROOT"
chmod 700 "$BACKUP_ROOT"

DATE="$(date +%Y-%m-%d)"
FINAL="$BACKUP_ROOT/$DATE"
# Build in a hidden temp dir and rename at the end, so a failed run never leaves a
# half-written dated folder that looks like a good backup.
WORK="$(mktemp -d "$BACKUP_ROOT/.partial-$DATE.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/photos"

log "dumping schema (reference only)"
pg_dump --schema-only --no-owner --no-privileges --schema=public --file="$WORK/schema.sql"

log "dumping data (auth users and identities first, then public)"
{
  # Supabase's own dumps do this: skip FK triggers so load order inside a table can't fail.
  echo "SET session_replication_role = replica;"
  pg_dump --data-only --no-owner --no-privileges --table=auth.users --table=auth.identities
  pg_dump --data-only --no-owner --no-privileges --schema=public
} > "$WORK/data.sql"

# Lists object paths under a prefix, recursing into folders (entries with a null id).
list_objects() {
  local prefix="$1" offset=0 page n
  while :; do
    page="$(curl_auth | curl -sS --fail-with-body -K - -X POST \
      -H 'Content-Type: application/json' \
      -d "$(jq -nc --arg p "$prefix" --argjson o "$offset" \
            '{prefix:$p,limit:100,offset:$o,sortBy:{column:"name",order:"asc"}}')" \
      "$SUPABASE_URL/storage/v1/object/list/$BUCKET")"
    n="$(jq 'length' <<<"$page")"
    [ "$n" -eq 0 ] && break
    jq -r '.[] | select(.id != null) | .name' <<<"$page" | while IFS= read -r name; do
      echo "${prefix:+$prefix/}$name"
    done
    jq -r '.[] | select(.id == null) | .name' <<<"$page" | while IFS= read -r folder; do
      list_objects "${prefix:+$prefix/}$folder"
    done
    [ "$n" -lt 100 ] && break
    offset=$((offset + n))
  done
}

log "downloading photos from bucket $BUCKET"
list_objects "" > "$WORK/photo-list.txt"
photo_count=0
while IFS= read -r obj; do
  [ -z "$obj" ] && continue
  mkdir -p "$WORK/photos/$(dirname "$obj")"
  curl_auth | curl -sS --fail -K - -o "$WORK/photos/$obj" "$SUPABASE_URL/storage/v1/object/$BUCKET/$(enc_path "$obj")"
  photo_count=$((photo_count + 1))
done < "$WORK/photo-list.txt"
rm -f "$WORK/photo-list.txt"

q() { psql -Atqc "select count(*) from $1"; }
expected_photos="$(q "public.children where photo_path is not null")"
members="$(q public.family_members)"
users="$(q auth.users)"
if [ "$photo_count" -ne "$expected_photos" ]; then
  echo "FAILED: downloaded $photo_count photos but children rows reference $expected_photos" >&2
  exit 1
fi
if [ "$users" -eq 0 ] && [ "$members" -gt 0 ]; then
  echo "FAILED: auth.users is empty but family_members has $members rows (wrong key or role?)" >&2
  exit 1
fi

photo_bytes="$(find "$WORK/photos" -type f -exec stat -f %z {} + | awk '{s+=$1} END {print s+0}')"
{
  echo "backup_date: $DATE"
  echo "created_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "rows.families: $(q public.families)"
  echo "rows.children: $(q public.children)"
  echo "rows.family_members: $members"
  echo "rows.auth.users: $users"
  echo "photos.count: $photo_count"
  echo "photos.expected: $expected_photos"
  echo "photos.bytes: $photo_bytes"
  echo "schema.sql.bytes: $(stat -f %z "$WORK/schema.sql")"
  echo "data.sql.bytes: $(stat -f %z "$WORK/data.sql")"
} > "$WORK/manifest.txt"

chmod -R go-rwx "$WORK"
# Same-day rerun: move the old copy aside, put the new one in place, then delete the old.
aside=""
if [ -e "$FINAL" ]; then
  aside="$BACKUP_ROOT/.replaced-$DATE.$$"
  mv "$FINAL" "$aside"
fi
mv "$WORK" "$FINAL"
trap - EXIT
[ -n "$aside" ] && rm -rf "$aside"
log "backup written to $FINAL"
cat "$FINAL/manifest.txt"

# Prune: newest $KEEP dated folders, and leftovers of failed runs older than a day.
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d \( -name '.partial-*' -o -name '.replaced-*' \) -mtime +1 -exec rm -rf {} + || true
old="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' | sort -r | tail -n +"$((KEEP + 1))")"
if [ -n "$old" ]; then
  while IFS= read -r dir; do
    log "pruning $dir"
    rm -rf "$dir"
  done <<<"$old"
fi
log "done"
