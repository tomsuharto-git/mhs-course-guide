#!/usr/bin/env bash
# Weekly backup of the MHS Course Guide Supabase project (free plan: no automatic backups).
#
# Needs in the environment (from 1Password via `op run`, see backup.env.tpl):
#   SUPABASE_DB_URL       postgres connection string. Use the pooler in SESSION mode (port 5432,
#                         not 6543): the direct host is IPv6-only and transaction mode breaks pg_dump.
#   SUPABASE_URL          https://<ref>.supabase.co
#   SUPABASE_SERVICE_KEY  secret key, used only to download photos
# Optional: BACKUP_ROOT (default ~/Backups/mhs-course-guide), KEEP (default 8), PGSSLMODE (default require),
# BACKUP_RECIPIENT_FILE (default backup-recipient.txt next to this script).
#
# Output: <date>.tar.age, encrypted with age to the public key in the recipient file, and
# <date>.manifest.txt (counts and sizes only). This job never holds the private key. Inside the
# archive: schema.sql (reference only), data.sql (auth users + identities and public, one snapshot),
# photos/, manifest.txt. The plaintext exists only in a hidden mode-700 folder while the script runs.
# To restore: apply the repo migrations to a fresh project, then run scripts/restore-supabase.sh.
# Secrets stay out of argv (see _common.sh).
# Requires libpq and age (`brew install libpq age`), jq, curl.
set -euo pipefail
umask 077

# Not needed here (and it can read the whole Automation vault): drop it from this process.
unset OP_SERVICE_ACCOUNT_TOKEN

export PATH="/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/_common.sh
. "$here/_common.sh"

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is not set}"
: "${SUPABASE_URL:?SUPABASE_URL is not set}"
: "${SUPABASE_SERVICE_KEY:?SUPABASE_SERVICE_KEY is not set}"
need_tools pg_dump psql jq curl python3 tar age

BACKUP_ROOT="${BACKUP_ROOT:-$HOME/Backups/mhs-course-guide}"
KEEP="${KEEP:-8}"
[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || { echo "KEEP must be a positive integer" >&2; exit 1; }
# Each backup is kept for up to 8 weeks (the privacy policy says so).
MAX_AGE_DAYS=56
BACKUP_RECIPIENT_FILE="${BACKUP_RECIPIENT_FILE:-$here/backup-recipient.txt}"
[ -s "$BACKUP_RECIPIENT_FILE" ] || { echo "the recipient file (age public key) is missing or empty: $BACKUP_RECIPIENT_FILE" >&2; exit 1; }
BUCKET="child-photos"
SUPABASE_URL="${SUPABASE_URL%/}"
load_pg_env SUPABASE_DB_URL
unset SUPABASE_DB_URL

mkdir -p "$BACKUP_ROOT"
chmod 700 "$BACKUP_ROOT"

# A killed run (SIGKILL, power loss) can't clean up after itself, and its folder holds plaintext.
# Runs are limited to 15 minutes, so an hour old means dead.
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d \
  -name '.partial-[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].??????' -mmin +60 -exec rm -rf {} +

DATE="$(date +%Y-%m-%d)"
# Build in a hidden temp dir and rename at the end, so a failed run never leaves a
# half-written file that looks like a good backup, and never leaves plaintext.
PARTIAL="$(mktemp -d "$BACKUP_ROOT/.partial-$DATE.XXXXXX")"
remove_on_exit "$PARTIAL"
WORK="$PARTIAL/contents"
mkdir -p "$WORK/photos"

log "dumping schema (reference only)"
pg_dump --schema-only --no-owner --no-privileges --schema=public --file="$WORK/schema.sql"

log "dumping data (auth users and identities, and public)"
{
  # Supabase's own dumps do this: skip FK triggers so load order inside a table can't fail.
  echo "SET session_replication_role = replica;"
  # One pg_dump call is one snapshot. Two calls could catch a sign-up in between and
  # keep a family_members row whose user isn't in the dump; replica mode would then
  # restore that dangling reference without complaint.
  pg_dump --data-only --no-owner --no-privileges \
    --table=auth.users --table=auth.identities --table='public.*'
} > "$WORK/data.sql"

log "downloading photos from bucket $BUCKET"
list_objects "" > "$WORK/photo-list.txt"
photo_count=0
while IFS="$TAB" read -r obj _; do
  [ -z "$obj" ] && continue
  mkdir -p "$WORK/photos/$(dirname "$obj")"
  curl_auth | curl -sS --fail -K - -o "$WORK/photos/$obj" "$SUPABASE_URL/storage/v1/object/$BUCKET/$(enc_path "$obj")"
  photo_count=$((photo_count + 1))
done < "$WORK/photo-list.txt"
rm -f "$WORK/photo-list.txt"

q() { psql -Atqc "select count(*) from $1"; }
members="$(q public.family_members)"
users="$(q auth.users)"
if [ "$users" -eq 0 ] && [ "$members" -gt 0 ]; then
  echo "FAILED: auth.users is empty but family_members has $members rows (wrong key or role?)" >&2
  exit 1
fi

# Every photo a child row points at must be in the backup. Extra bucket objects (orphans left
# by deleted children) are kept and reported, not a failure.
referenced="$WORK/.referenced.txt"
psql -Atqc "select photo_path from public.children where photo_path is not null" | LC_ALL=C sort > "$referenced"
expected_photos="$(wc -l < "$referenced" | tr -d ' ')"
missing=0
while IFS= read -r ref; do
  [ -f "$WORK/photos/$ref" ] || missing=$((missing + 1))
done < "$referenced"
if [ "$missing" -gt 0 ]; then
  echo "FAILED: $missing of $expected_photos photos referenced by children rows are missing from the bucket" >&2
  exit 1
fi
orphans="$(find "$WORK/photos" -type f | sed "s|^$WORK/photos/||" | LC_ALL=C sort | LC_ALL=C comm -23 - "$referenced" | wc -l | tr -d ' ')"
rm -f "$referenced"
if [ "$orphans" -gt 0 ]; then
  log "WARNING: $orphans bucket object(s) are not referenced by any child (kept in the backup)"
fi

# Every value goes into a variable first: a failure inside `echo "$(...)"` wouldn't stop the script.
photo_bytes="$(find "$WORK/photos" -type f -exec stat -f %z {} + | awk '{s+=$1} END {print s+0}')"
created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
families="$(q public.families)"
children="$(q public.children)"
enrollments="$(q public.enrollments)"
grades="$(q public.grades)"
invites="$(q public.family_invites)"
activity="$(q public.user_activity)"
terms="$(q public.terms_acceptances)"
schema_bytes="$(stat -f %z "$WORK/schema.sql")"
data_bytes="$(stat -f %z "$WORK/data.sql")"
cat > "$WORK/manifest.txt" <<EOF
backup_date: $DATE
created_at: $created_at
rows.families: $families
rows.children: $children
rows.family_members: $members
rows.enrollments: $enrollments
rows.grades: $grades
rows.family_invites: $invites
rows.user_activity: $activity
rows.terms_acceptances: $terms
rows.auth.users: $users
photos.count: $photo_count
photos.referenced: $expected_photos
photos.orphans: $orphans
photos.bytes: $photo_bytes
schema.sql.bytes: $schema_bytes
data.sql.bytes: $data_bytes
EOF

log "encrypting"
# COPYFILE_DISABLE and the two flags keep macOS "._" files and extended attributes out.
if ! COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -cf - -C "$WORK" . \
  | age -R "$BACKUP_RECIPIENT_FILE" -o "$PARTIAL/archive.tar.age"; then
  echo "FAILED: encryption failed, no backup was written" >&2
  exit 1
fi
[ -s "$PARTIAL/archive.tar.age" ] || { echo "FAILED: encryption failed, the archive is empty" >&2; exit 1; }

# A same-day rerun replaces the earlier files. Each mv is a rename on one volume.
mv -f "$PARTIAL/archive.tar.age" "$BACKUP_ROOT/$DATE.tar.age"
mv -f "$WORK/manifest.txt" "$BACKUP_ROOT/$DATE.manifest.txt"
rm -rf "$PARTIAL"
trap - EXIT
log "backup written to $BACKUP_ROOT/$DATE.tar.age"
cat "$BACKUP_ROOT/$DATE.manifest.txt"

# Prune, only now that a good new backup exists. Keep the newest $KEEP that are under
# $MAX_AGE_DAYS days old, by the date in the name. At exactly 56 days a backup goes too: waiting
# for the next weekly run would make it 9 weeks. Only files with this script's own names are
# touched, never the folders that older versions wrote.
cutoff="$(date -v-"${MAX_AGE_DAYS}"d +%Y-%m-%d)"
own_date='[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
keep_dates=" $DATE $(cd "$BACKUP_ROOT" && find . -mindepth 1 -maxdepth 1 -type f -name "$own_date.tar.age" \
  | cut -c 3-12 | LC_ALL=C sort -r | awk -v cutoff="$cutoff" -v keep="$KEEP" '$0 > cutoff && n++ < keep' | tr '\n' ' ') "
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type f \( -name "$own_date.tar.age" -o -name "$own_date.manifest.txt" \) -print0 \
  | while IFS= read -r -d '' file; do
      name="${file##*/}"
      case "$keep_dates" in *" ${name:0:10} "*) continue ;; esac
      log "pruning $name"
      rm -f "$file"
    done
log "done"
