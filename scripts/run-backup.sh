#!/usr/bin/env bash
# Unattended entry point for launchd. Loads the 1Password service-account token the same way
# ~/.zshenv does for Claude shells (a Keychain lookup; the token is never stored in a file),
# runs the backup under a hard time limit, and raises an alert on failure.
#
# Optional env: TIME_LIMIT_SECS (default 900), OP_BIN (default /opt/homebrew/bin/op).
set -uo pipefail

OP_BIN="${OP_BIN:-/opt/homebrew/bin/op}"
LIMIT="${TIME_LIMIT_SECS:-900}"
ts() { date '+%Y-%m-%d %H:%M:%S'; }

fail() {
  echo "$(ts) BACKUP FAILED: $1"
  /usr/bin/osascript -e "display notification \"$1 See ~/Library/Logs/mhs-backup.log\" with title \"MHS backup failed\"" >/dev/null 2>&1 || true
  exit 1
}

cd "$(dirname "${BASH_SOURCE[0]}")/.." || fail "cannot cd to the repo folder."

# TODO(security): this token can read and write the whole Automation vault. Replace it with a
# read-only service-account token scoped to the mhs-course-guide item (its own Keychain entry).
if [ -z "${OP_SERVICE_ACCOUNT_TOKEN:-}" ]; then
  OP_SERVICE_ACCOUNT_TOKEN="$(/usr/bin/security find-generic-password -s op-service-account-claude -w 2>/dev/null)" || true
  [ -n "$OP_SERVICE_ACCOUNT_TOKEN" ] || fail "no 1Password token in the Keychain (is the login keychain unlocked?)."
  export OP_SERVICE_ACCOUNT_TOKEN
fi
export OP_BIOMETRIC_UNLOCK_ENABLED=false

echo "$(ts) backup starting"
# Own process group (job control) so the watchdog can kill op and everything under it.
set -m
"$OP_BIN" run --env-file=scripts/backup.env.tpl -- scripts/backup-supabase.sh &
pid=$!
set +m
( sleep "$LIMIT"; kill -TERM -- "-$pid" 2>/dev/null; sleep 5; kill -KILL -- "-$pid" 2>/dev/null ) &
watchdog=$!

wait "$pid"
code=$?
pkill -P "$watchdog" 2>/dev/null; kill "$watchdog" 2>/dev/null; wait "$watchdog" 2>/dev/null

if [ "$code" -ge 128 ]; then
  fail "the backup was stopped after ${LIMIT}s (time limit) or killed (exit $code)."
elif [ "$code" -ne 0 ]; then
  fail "the backup script exited with code $code."
fi
echo "$(ts) backup finished OK"
