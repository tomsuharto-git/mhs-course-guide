#!/usr/bin/env bash
# Weekly backup of the MHS Course Guide Supabase project (free plan: no automatic backups).
#
# Needs in the environment (from 1Password via `op run`, see backup.env.tpl):
#   SUPABASE_DB_URL       postgres connection string (use the pooler URL: the direct host is IPv6-only)
#   SUPABASE_URL          https://<ref>.supabase.co
#   SUPABASE_SERVICE_KEY  secret key, used only to download photos
# Optional: BACKUP_ROOT (default ~/Backups/mhs-course-guide), KEEP (default 8).
#
# Secrets stay out of argv (visible in `ps`): pg_dump/psql read the connection string from
# PG* environment variables (parsed from the URL), and curl reads its auth headers from a
# config on stdin. Requires libpq (`brew install libpq`), jq, curl.
set -euo pipefail

export PATH="/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is not set}"
: "${SUPABASE_URL:?SUPABASE_URL is not set}"
: "${SUPABASE_SERVICE_KEY:?SUPABASE_SERVICE_KEY is not set}"
for tool in pg_dump psql jq curl; do
  command -v "$tool" >/dev/null || { echo "missing tool: $tool (brew install libpq jq)" >&2; exit 1; }
done

BACKUP_ROOT="${BACKUP_ROOT:-$HOME/Backups/mhs-course-guide}"
KEEP="${KEEP:-8}"
BUCKET="child-photos"
SUPABASE_URL="${SUPABASE_URL%/}"
# Split the connection string into PG* variables (libpq does not read a URI from PGDATABASE).
# python3 reads it from the environment, so it never reaches argv.
eval "$(python3 -I -c '
import os, shlex
from urllib.parse import urlsplit, unquote
u = urlsplit(os.environ["SUPABASE_DB_URL"])
for k, v in (("PGHOST", u.hostname), ("PGPORT", u.port or 5432), ("PGUSER", unquote(u.username or "")),
             ("PGPASSWORD", unquote(u.password or "")), ("PGDATABASE", (u.path or "/postgres")[1:] or "postgres")):
    print("export %s=%s" % (k, shlex.quote(str(v))))
')"
export PGCONNECT_TIMEOUT=30
unset SUPABASE_DB_URL

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

mkdir -p "$BACKUP_ROOT"
chmod 700 "$BACKUP_ROOT"

DATE="$(date +%Y-%m-%d)"
FINAL="$BACKUP_ROOT/$DATE"
# Build in a hidden temp dir and rename at the end, so a failed run never leaves a
# half-written dated folder that looks like a good backup.
WORK="$(mktemp -d "$BACKUP_ROOT/.partial-$DATE.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/photos"

log "dumping schema"
pg_dump --schema-only --no-owner --no-privileges --schema=public --file="$WORK/schema.sql"

log "dumping data (public tables, auth users and identities)"
{
  pg_dump --data-only --no-owner --no-privileges --schema=public
  pg_dump --data-only --no-owner --no-privileges --table=auth.users --table=auth.identities
} > "$WORK/data.sql"

curl_auth() { # prints a curl config to stdin: the key never appears in argv
  printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' "$SUPABASE_SERVICE_KEY" "$SUPABASE_SERVICE_KEY"
}

# Lists object paths under a prefix, recursing into folders (entries with a null id).
list_objects() {
  local prefix="$1" offset=0 page n
  while :; do
    page="$(curl_auth | curl -sS --fail-with-body -K - -X POST \
      -H 'Content-Type: application/json' \
      -d "$(jq -nc --arg p "$prefix" --argjson o "$offset" '{prefix:$p,limit:100,offset:$o}')" \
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
  curl_auth | curl -sS --fail -K - -o "$WORK/photos/$obj" "$SUPABASE_URL/storage/v1/object/$BUCKET/$obj"
  photo_count=$((photo_count + 1))
done < "$WORK/photo-list.txt"
rm -f "$WORK/photo-list.txt"

q() { psql -Atqc "select count(*) from $1"; }
photo_bytes="$(find "$WORK/photos" -type f -exec stat -f %z {} + | awk '{s+=$1} END {print s+0}')"
{
  echo "backup_date: $DATE"
  echo "created_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "rows.families: $(q public.families)"
  echo "rows.children: $(q public.children)"
  echo "rows.family_members: $(q public.family_members)"
  echo "rows.auth.users: $(q auth.users)"
  echo "photos.count: $photo_count"
  echo "photos.bytes: $photo_bytes"
  echo "schema.sql.bytes: $(stat -f %z "$WORK/schema.sql")"
  echo "data.sql.bytes: $(stat -f %z "$WORK/data.sql")"
} > "$WORK/manifest.txt"

chmod -R go-rwx "$WORK"
rm -rf "$FINAL"
mv "$WORK" "$FINAL"
trap - EXIT
log "backup written to $FINAL"
cat "$FINAL/manifest.txt"

# Keep the newest $KEEP dated folders.
old="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' | sort -r | tail -n +"$((KEEP + 1))")"
if [ -n "$old" ]; then
  while IFS= read -r dir; do
    log "pruning $dir"
    rm -rf "$dir"
  done <<<"$old"
fi
log "done"
