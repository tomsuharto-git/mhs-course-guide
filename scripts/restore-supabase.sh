#!/usr/bin/env bash
# Restore a backup made by backup-supabase.sh into a project that already has the repo
# migrations applied (empty tables). Usage: restore-supabase.sh <date>.tar.age --yes
# An already decrypted backup folder works too.
#
# Needs in the environment:
#   TARGET_DB_URL         postgres connection string of the TARGET project (session-mode pooler)
#   SUPABASE_URL          the target's https URL
#   SUPABASE_SERVICE_KEY  the target's secret key (photo upload)
#   BACKUP_AGE_KEY        the age private key, for a .tar.age (it reaches age through a file
#                         descriptor, never argv or a file)
# Optional: PGSSLMODE (default require; use prefer for the local stack).
#
# Steps: refuse unless the target tables are empty, decrypt into a private temp folder that is
# deleted on exit, load data.sql in one transaction,
# upload photos/ with upsert. Restore path is always: migrations, then this script.
set -euo pipefail
umask 077

# Not needed here (and it can read the whole Automation vault): drop it from this process.
unset OP_SERVICE_ACCOUNT_TOKEN

export PATH="/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/_common.sh
. "$here/_common.sh"

# Taken out of the environment, so no child process inherits it.
age_key="${BACKUP_AGE_KEY:-}"
unset BACKUP_AGE_KEY

source="${1:?usage: restore-supabase.sh <date>.tar.age --yes}"
[ "${2:-}" = "--yes" ] || { echo "usage: restore-supabase.sh <date>.tar.age --yes (shows the targets, then writes to them)" >&2; exit 1; }
: "${TARGET_DB_URL:?TARGET_DB_URL is not set}"
: "${SUPABASE_URL:?SUPABASE_URL is not set}"
: "${SUPABASE_SERVICE_KEY:?SUPABASE_SERVICE_KEY is not set}"
need_tools psql jq curl python3
check_backup_dir() { [ -f "$1/data.sql" ] && [ -d "$1/photos" ] || { echo "$source is not a backup" >&2; return 1; }; }
if [ -d "$source" ]; then
  check_backup_dir "$source"
elif [ -f "$source" ]; then
  need_tools age tar
  [ -n "$age_key" ] || { echo "BACKUP_AGE_KEY is not set (needed to open $source)" >&2; exit 1; }
else
  echo "$source does not exist" >&2
  exit 1
fi
BUCKET="child-photos"
SUPABASE_URL="${SUPABASE_URL%/}"
load_pg_env TARGET_DB_URL
unset TARGET_DB_URL

check_same_project

existing="$(psql -Atqc "select (select count(*) from public.families) + (select count(*) from public.children) + (select count(*) from public.family_members) + (select count(*) from public.enrollments) + (select count(*) from public.grades) + (select count(*) from public.family_invites) + (select count(*) from auth.users) + (select count(*) from storage.objects where bucket_id = '$BUCKET')")"
if [ "$existing" -ne 0 ]; then
  echo "refusing: target already has $existing rows/objects (families, children, members, enrollments, grades, invites, users, photos). Restore only into a fresh project." >&2
  exit 1
fi

dir="$source"
if [ -f "$source" ]; then
  log "decrypting"
  dir="$(mktemp -d "${TMPDIR:-/tmp}/mhs-restore.XXXXXX")"
  trap 'rm -rf "$dir"' EXIT
  # printf is a shell builtin and <( ) is a pipe. A here-string would write the key to a temp file.
  if ! age -d -i <(printf '%s\n' "$age_key") "$source" | tar -xf - -C "$dir"; then
    echo "could not decrypt and unpack $source (wrong key, or a damaged file). Nothing was restored." >&2
    exit 1
  fi
  check_backup_dir "$dir"
fi
unset age_key

log "loading data.sql"
psql -v ON_ERROR_STOP=1 --single-transaction -q -f "$dir/data.sql" >/dev/null

log "uploading photos"
n=0
while IFS= read -r -d '' f; do
  obj="${f#"$dir/photos/"}"
  curl_auth | curl -sS --fail -K - -X POST -H 'x-upsert: true' -H 'Content-Type: image/jpeg' \
    --data-binary "@$f" "$SUPABASE_URL/storage/v1/object/$BUCKET/$(enc_path "$obj")" >/dev/null
  n=$((n + 1))
done < <(find "$dir/photos" -type f -print0)

log "restored: families $(psql -Atqc 'select count(*) from public.families'), children $(psql -Atqc 'select count(*) from public.children'), invites $(psql -Atqc 'select count(*) from public.family_invites'), auth users $(psql -Atqc 'select count(*) from auth.users'), photos $n"
