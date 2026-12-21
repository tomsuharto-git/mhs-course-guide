# Shared by backup-supabase.sh, restore-supabase.sh and sweep-orphan-photos.sh (sourced, not run).

TAB="$(printf '\t')"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

# need_tools TOOL...: fail with the name of the first one that isn't on PATH.
need_tools() {
  local tool
  for tool in "$@"; do
    command -v "$tool" >/dev/null || { echo "missing tool: $tool (brew install libpq jq age)" >&2; return 1; }
  done
}

# remove_on_exit DIR: delete DIR however the script ends. A plain EXIT trap isn't enough: a second
# TERM (the watchdog's, then op passing its own on) would end bash, or the rm under it, halfway
# through, leaving plaintext. So TERM, INT and HUP are turned into a normal exit, and ignored
# while the cleanup runs. rm inherits the ignore.
remove_on_exit() {
  CLEANUP_DIR="$1"
  trap 'trap "" TERM INT HUP; rm -rf "$CLEANUP_DIR"' EXIT
  trap 'trap "" TERM INT HUP; exit 143' TERM
  trap 'trap "" TERM INT HUP; exit 130' INT
  trap 'trap "" TERM INT HUP; exit 129' HUP
}

# load_pg_env VARNAME: split the postgres URL held in $VARNAME into PG* variables.
# libpq does not read a URI from PGDATABASE, and passing the URL as an argument would
# put the password in `ps`. python3 reads it from the environment instead. Errors never
# echo any part of the URL.
load_pg_env() {
  local out
  out="$(PG_URL_VAR="$1" python3 -I -c '
import os, shlex, sys
from urllib.parse import urlsplit, unquote
try:
    u = urlsplit(os.environ[os.environ["PG_URL_VAR"]])
    if u.scheme not in ("postgres", "postgresql") or not u.hostname:
        raise ValueError
    vals = (("PGHOST", u.hostname), ("PGPORT", u.port or 5432), ("PGUSER", unquote(u.username or "")),
            ("PGPASSWORD", unquote(u.password or "")), ("PGDATABASE", (u.path or "/postgres")[1:] or "postgres"))
except Exception:
    sys.exit(1)
for k, v in vals:
    print("export %s=%s" % (k, shlex.quote(str(v))))
')" || { echo "$1 is not a valid postgres connection string (postgres://user:password@host:port/db)" >&2; return 1; }
  eval "$out"
  # Cloud requires TLS. The local stack has none: set PGSSLMODE=prefer to test against it.
  export PGSSLMODE="${PGSSLMODE:-require}"
  export PGCONNECT_TIMEOUT=30
}

# Curl auth config on stdout, for `curl -K -`: the key never appears in argv.
curl_auth() {
  printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' "$SUPABASE_SERVICE_KEY" "$SUPABASE_SERVICE_KEY"
}

# Percent-encode each segment of a/b/c.
enc_path() { jq -rn --arg p "$1" '$p | split("/") | map(@uri) | join("/")'; }

# check_same_project: the DB target (PG* vars, after load_pg_env) and SUPABASE_URL must be the same
# project, so a restore can't load one project's database and upload photos to another.
# Cloud: the project ref is the first label of SUPABASE_URL's host and appears in the DB user
# (pooler: postgres.<ref>) or host (direct: db.<ref>.supabase.co). Local: both are 127.0.0.1/localhost.
# Prints both targets (no secrets). Returns 1 on mismatch.
check_same_project() {
  local urlhost ref
  urlhost="$(python3 -I -c 'import sys; from urllib.parse import urlsplit; print(urlsplit(sys.argv[1]).hostname or "")' "$SUPABASE_URL")"
  echo "database target: host=$PGHOST port=$PGPORT user=$PGUSER db=$PGDATABASE"
  echo "storage target:  host=$urlhost"
  case "$urlhost" in
    127.0.0.1|localhost)
      case "$PGHOST" in 127.0.0.1|localhost) return 0 ;; esac ;;
    *.supabase.co)
      ref="${urlhost%%.*}"
      if [ -n "$ref" ] && { [ "$PGUSER" = "postgres.$ref" ] || [ "$PGHOST" = "db.$ref.supabase.co" ]; }; then return 0; fi ;;
  esac
  echo "refusing: the database target and SUPABASE_URL are not the same project" >&2
  return 1
}

# list_objects PREFIX: every object in $BUCKET under a prefix, recursing into folders (entries with
# a null id). One line each: path, created_at, updated_at, tab-separated. Returns 1 on any request
# error or on an answer that isn't a list of named entries. It checks every step itself, because
# `set -e` is off inside a function called from `if` or `||`.
list_objects() {
  local prefix="$1" offset=0 page n
  while :; do
    page="$(curl_auth | curl -sS --fail-with-body -K - -X POST \
      -H 'Content-Type: application/json' \
      -d "$(jq -nc --arg p "$prefix" --argjson o "$offset" \
            '{prefix:$p,limit:100,offset:$o,sortBy:{column:"name",order:"asc"}}')" \
      "$SUPABASE_URL/storage/v1/object/list/$BUCKET")" || return 1
    n="$(jq -er 'if type == "array" and all(.[]; (.name | type) == "string" and (.name | test("[[:cntrl:]]") | not))
                 then length else error("not a list of objects") end' <<<"$page")" || return 1
    [[ "$n" =~ ^[0-9]+$ ]] || return 1
    [ "$n" -eq 0 ] && break
    jq -r --arg p "${prefix:+$prefix/}" \
      '.[] | select(.id != null) | [$p + .name, .created_at, .updated_at] | join("\t")' <<<"$page" || return 1
    jq -r '.[] | select(.id == null) | .name' <<<"$page" | while IFS= read -r folder; do
      list_objects "${prefix:+$prefix/}$folder" || exit 1
    done || return 1
    [ "$n" -lt 100 ] && break
    offset=$((offset + n))
  done
}
