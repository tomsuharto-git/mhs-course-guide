# Shared by backup-supabase.sh and restore-supabase.sh (sourced, not run).

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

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
