#!/usr/bin/env bash
# Deletes photos whose child no longer exists. They are left behind when an account is deleted and
# the browser stops halfway, or when an inactive account is removed (SQL can't delete photos).
#
# Needs the same environment as backup-supabase.sh (SUPABASE_DB_URL, SUPABASE_URL,
# SUPABASE_SERVICE_KEY). Optional: MAX_ORPHANS (default 25, at most 1000), PGSSLMODE, and
# ALLOW_EMPTY_CHILDREN=1 (see below).
#
# It deletes children's photos, so every doubt means deleting nothing and exiting non-zero:
# a failed or odd listing, a failed or odd children query, or more than MAX_ORPHANS orphans. If it
# refuses, look at why first, then run it once with a higher MAX_ORPHANS.
# No child rows at all while orphans exist is also refused: a wiped or half-restored table looks
# exactly like that. If every family really has left, run it once with ALLOW_EMPTY_CHILDREN=1. That
# lifts this one check and nothing else.
#
# A photo belongs to a child when it sits at {family_id}/{child_id}.jpg. photo_path isn't used: an
# upload whose row update failed has none. Photos under 24 hours old are left for the next run.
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
need_tools psql jq curl python3

die() { echo "SWEEP FAILED: $1. No photos were deleted." >&2; exit 1; }

MAX_ORPHANS="${MAX_ORPHANS:-25}"
# 1000 is also the most the storage API deletes in one request.
[[ "$MAX_ORPHANS" =~ ^[0-9]{1,4}$ ]] && [ "$MAX_ORPHANS" -le 1000 ] || die "MAX_ORPHANS must be a number from 0 to 1000"
BUCKET="child-photos"
SUPABASE_URL="${SUPABASE_URL%/}"
load_pg_env SUPABASE_DB_URL
unset SUPABASE_DB_URL
# Another project's children would make every photo here look like an orphan.
check_same_project || die "wrong target"

work="$(mktemp -d "${TMPDIR:-/tmp}/mhs-sweep.XXXXXX")"
remove_on_exit "$work"
PHOTO_RE='^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]jpg$'

# expected_photos FILE: writes the photo path of every child row, sorted. The count comes from the
# same snapshot and must match the rows received. row_security=off makes the query fail, rather than
# return fewer rows, for a role that can't see them all.
expected_photos() {
  psql -X -v ON_ERROR_STOP=1 -Atqc "
    set row_security = off;
    with c as materialized (select family_id::text || '/' || id::text || '.jpg' as path from public.children)
    select path from c union all select 'count:' || count(*) from c" > "$work/rows" || die "the children query failed"
  grep -v '^count:[0-9][0-9]*$' "$work/rows" | LC_ALL=C sort > "$1" || [ "${PIPESTATUS[0]}" -eq 1 ] || die "the children query could not be read"
  if grep -Evq "$PHOTO_RE" "$1" || [ "$(grep '^count:' "$work/rows")" != "count:$(wc -l < "$1" | tr -d ' ')" ]; then
    die "the answer to the children query was not understood"
  fi
}

# List first, then read the rows: a child added in between is then seen, not swept.
list_objects "" > "$work/objects" || die "the photo listing failed"
expected_photos "$work/expected"

# Only names the site itself can write are candidates. Anything else was put there by hand.
# sort -u: a path listed twice (a page boundary moving under us) is still one photo.
cut -f 1 "$work/objects" | LC_ALL=C sort -u > "$work/names" || die "the photo listing could not be read"
{ grep -E "$PHOTO_RE" "$work/names" || [ $? -eq 1 ]; } > "$work/photos" || die "the photo listing could not be read"
odd=$(($(wc -l < "$work/names") - $(wc -l < "$work/photos")))
[ "$odd" -eq 0 ] || log "WARNING: $odd object(s) in the bucket don't have a photo's name. Left alone."

LC_ALL=C comm -23 "$work/photos" "$work/expected" > "$work/orphans" || die "the comparison failed"
total="$(wc -l < "$work/orphans" | tr -d ' ')"
if [ "$total" -gt "$MAX_ORPHANS" ]; then
  die "refusing: $total photos have no child row, more than the limit of $MAX_ORPHANS"
fi
# refuse_if_no_children ROWS CANDIDATES
refuse_if_no_children() {
  if [ ! -s "$1" ] && [ -s "$2" ] && [ "${ALLOW_EMPTY_CHILDREN:-}" != "1" ]; then
    die "refusing: there are no child rows at all, so every photo looks orphaned. If every family really has left, run once with ALLOW_EMPTY_CHILDREN=1"
  fi
}
refuse_if_no_children "$work/expected" "$work/orphans"

# Old enough: both dates more than 24 hours ago. A date that can't be read stops the sweep.
jq -rR --argjson now "$(date +%s)" '
  def epoch: sub("[.][0-9]+"; "") | sub("[+]00:00$"; "Z") | fromdateiso8601;
  split("\t") | select(([.[1], .[2]] | map(epoch) | max) < $now - 86400) | .[0]
' "$work/objects" | LC_ALL=C sort -u > "$work/old" || die "the photo dates could not be read"
LC_ALL=C comm -12 "$work/orphans" "$work/old" > "$work/due" || die "the comparison failed"

# Read the rows again right before deleting, and drop anything that has a child after all.
expected_photos "$work/expected-now"
refuse_if_no_children "$work/expected-now" "$work/due"
LC_ALL=C comm -23 "$work/due" "$work/expected-now" > "$work/delete" || die "the comparison failed"
count="$(wc -l < "$work/delete" | tr -d ' ')"
if [ "$count" -eq 0 ]; then
  log "sweep: nothing to delete ($total orphaned, none due)"
  exit 0
fi

body="$(jq -Rnc '{prefixes: [inputs]}' "$work/delete")" || die "the delete request could not be built"
deleted="$(curl_auth | curl -sS --fail-with-body -K - -X DELETE -H 'Content-Type: application/json' \
  -d "$body" "$SUPABASE_URL/storage/v1/object/$BUCKET" | jq -er 'if type == "array" then length else error("not a list") end')" \
  || { echo "SWEEP FAILED: the delete request failed. Some of $count photos may remain." >&2; exit 1; }
if [ "$deleted" != "$count" ]; then
  echo "SWEEP FAILED: storage deleted $deleted of $count orphaned photos" >&2
  exit 1
fi
log "sweep: deleted $count orphaned photo(s), left $((total - count)) for later"
