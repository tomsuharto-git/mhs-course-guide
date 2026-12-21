#!/usr/bin/env bash
# Restore a backup made by backup-supabase.sh into a project that already has the repo
# migrations applied (empty tables). Usage: restore-supabase.sh <backup-dir> --yes
#
# Needs in the environment:
#   TARGET_DB_URL         postgres connection string of the TARGET project (session-mode pooler)
#   SUPABASE_URL          the target's https URL
#   SUPABASE_SERVICE_KEY  the target's secret key (photo upload)
# Optional: PGSSLMODE (default require; use prefer for the local stack).
#
# Steps: refuse unless the target tables are empty, load data.sql in one transaction,
# upload photos/ with upsert. Restore path is always: migrations, then this script.
set -euo pipefail

# Not needed here (and it can read the whole Automation vault): drop it from this process.
unset OP_SERVICE_ACCOUNT_TOKEN

export PATH="/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/_common.sh
. "$here/_common.sh"

dir="${1:?usage: restore-supabase.sh <backup-dir> --yes}"
[ "${2:-}" = "--yes" ] || { echo "usage: restore-supabase.sh <backup-dir> --yes (shows the targets, then writes to them)" >&2; exit 1; }
: "${TARGET_DB_URL:?TARGET_DB_URL is not set}"
: "${SUPABASE_URL:?SUPABASE_URL is not set}"
: "${SUPABASE_SERVICE_KEY:?SUPABASE_SERVICE_KEY is not set}"
[ -f "$dir/data.sql" ] && [ -d "$dir/photos" ] || { echo "$dir is not a backup folder" >&2; exit 1; }
for tool in psql jq curl python3; do
  command -v "$tool" >/dev/null || { echo "missing tool: $tool" >&2; exit 1; }
done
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
