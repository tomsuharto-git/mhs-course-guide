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
