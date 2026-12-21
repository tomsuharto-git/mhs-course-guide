#!/usr/bin/env bash
# Unattended entry point for launchd. Loads the 1Password service-account token the same way
# ~/.zshenv does for Claude shells (a Keychain lookup; the token is never stored in a file),
# runs the backup and then the orphan photo sweep, each under a hard time limit, and raises an
# alert if either fails. The sweep runs only after a good backup.
#
# Optional env: TIME_LIMIT_SECS (default 900), OP_BIN (default /opt/homebrew/bin/op),
# OSASCRIPT_BIN (default /usr/bin/osascript; tests replace it).
set -uo pipefail

OP_BIN="${OP_BIN:-/opt/homebrew/bin/op}"
LIMIT="${TIME_LIMIT_SECS:-900}"
ts() { date '+%Y-%m-%d %H:%M:%S'; }

fail() {
  echo "$(ts) BACKUP FAILED: $1"
  "${OSASCRIPT_BIN:-/usr/bin/osascript}" -e "display notification \"$1 See ~/Library/Logs/mhs-backup.log\" with title \"MHS backup failed\"" >/dev/null 2>&1 || true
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

# stop_group PID: TERM the process group, give it up to 60 seconds to clean up (the scripts delete
# their plaintext on the way out), then KILL whatever is left.
stop_group() {
  local i=0
  kill -TERM -- "-$1" 2>/dev/null || return 0
  while kill -0 -- "-$1" 2>/dev/null && [ "$i" -lt 300 ]; do sleep 0.2; i=$((i + 1)); done
  kill -KILL -- "-$1" 2>/dev/null || true
}

# run_step NAME SCRIPT: run a script with the 1Password secrets injected; alert and stop on failure.
run_step() {
  local name="$1" pid watchdog code
  echo "$(ts) $name starting"
  # Own process group (job control) so the watchdog can kill op and everything under it.
  set -m
  "$OP_BIN" run --env-file=scripts/backup.env.tpl -- "$2" &
  pid=$!
  set +m
  ( sleep "$LIMIT"; stop_group "$pid" ) &
  watchdog=$!

  wait "$pid"
  code=$?
  pkill -P "$watchdog" 2>/dev/null; kill "$watchdog" 2>/dev/null; wait "$watchdog" 2>/dev/null
  # op can exit before the script under it has finished (a stop, or op failing). Don't leave that
  # script running, or cut off its cleanup: stop it here the same way.
  [ "$code" -eq 0 ] || stop_group "$pid"

  if [ "$code" -ge 128 ]; then
    fail "the $name was stopped after ${LIMIT}s (time limit) or killed (exit $code)."
  elif [ "$code" -ne 0 ]; then
    fail "the $name script exited with code $code."
  fi
  echo "$(ts) $name finished OK"
}

run_step "backup" scripts/backup-supabase.sh
run_step "photo sweep" scripts/sweep-orphan-photos.sh
