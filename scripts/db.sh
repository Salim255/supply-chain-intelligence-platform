#!/usr/bin/env sh
# Project-local PostgreSQL cluster management (no Docker, no root, no systemd).
#
# The cluster lives in ./.local/postgres (gitignored) and listens on 127.0.0.1:${SCIP_PG_PORT:-5433}.
# It NEVER touches an existing PostgreSQL cluster: `init` refuses to run if the data
# directory already exists, and it uses its own port.
#
# Usage: scripts/db.sh <init|start|stop|status|create|reset-test|psql>
#   init        initdb a new cluster (superuser password generated into .local/postgres-superuser.pw)
#   start       start the cluster (pg_ctl), logs in .local/postgres.log
#   stop        stop the cluster
#   status      show cluster status
#   create      create application role + dev and test databases, write backend/.env if missing
#   reset-test  drop and recreate the isolated test database
#   reset-db N  drop and recreate database N (refuses the dev database; used for scip_e2e)
#   url N       print the connection URL for database N (app role; used by scripts)
#   psql        open psql on the dev database as the superuser
#
# Override binaries with PG_BIN=/path/to/postgres/bin if pg_ctl is not on PATH.
set -eu

ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)
LOCAL_DIR="$ROOT_DIR/.local"
PGDATA="$LOCAL_DIR/postgres"
PGLOG="$LOCAL_DIR/postgres.log"
PWFILE="$LOCAL_DIR/postgres-superuser.pw"
APP_PWFILE="$LOCAL_DIR/postgres-app.pw"
PORT="${SCIP_PG_PORT:-5433}"
HOST=127.0.0.1
SUPERUSER=scip_superuser
APP_USER="${SCIP_DB_USER:-scip_app}"
DEV_DB="${SCIP_DB_NAME:-scip}"
TEST_DB="${SCIP_TEST_DB_NAME:-scip_test}"
BIN_PREFIX=""
if [ -n "${PG_BIN:-}" ]; then BIN_PREFIX="$PG_BIN/"; fi

random_secret() {
  node -e "process.stdout.write(require('crypto').randomBytes(24).toString('base64url'))"
}

su_psql() {
  PGPASSWORD=$(cat "$PWFILE") "${BIN_PREFIX}psql" -h "$HOST" -p "$PORT" -U "$SUPERUSER" -v ON_ERROR_STOP=1 "$@"
}

cmd_init() {
  if [ -e "$PGDATA" ]; then
    echo "Refusing to init: $PGDATA already exists (existing clusters are never overwritten)." >&2
    exit 1
  fi
  mkdir -p "$LOCAL_DIR"
  chmod 700 "$LOCAL_DIR"
  random_secret > "$PWFILE"
  chmod 600 "$PWFILE"
  "${BIN_PREFIX}initdb" -D "$PGDATA" -U "$SUPERUSER" --pwfile="$PWFILE" \
    --auth=scram-sha-256 --encoding=UTF8 --locale=C >/dev/null
  {
    echo ""
    echo "# --- scip project-local settings ---"
    echo "listen_addresses = '127.0.0.1'"
    echo "port = $PORT"
    echo "unix_socket_directories = ''"
    echo "timezone = 'UTC'"
    echo "log_timezone = 'UTC'"
    echo "max_connections = 50"
  } >> "$PGDATA/postgresql.conf"
  echo "Initialised cluster in $PGDATA (port $PORT). Superuser password: $PWFILE"
}

cmd_start() {
  if "${BIN_PREFIX}pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
    echo "PostgreSQL already running on $HOST:$PORT"
    return 0
  fi
  "${BIN_PREFIX}pg_ctl" -D "$PGDATA" -l "$PGLOG" -w -t 30 start >/dev/null
  echo "PostgreSQL started on $HOST:$PORT (log: $PGLOG)"
}

cmd_stop() {
  "${BIN_PREFIX}pg_ctl" -D "$PGDATA" -m fast -w stop >/dev/null && echo "PostgreSQL stopped"
}

cmd_status() {
  "${BIN_PREFIX}pg_ctl" -D "$PGDATA" status || true
}

ensure_database() {
  db="$1"
  exists=$(su_psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'")
  if [ "$exists" != "1" ]; then
    su_psql -d postgres -c "CREATE DATABASE \"$db\" OWNER \"$APP_USER\" ENCODING 'UTF8' TEMPLATE template0" >/dev/null
    echo "Created database $db"
  fi
  su_psql -d "$db" -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT ALL ON SCHEMA public TO \"$APP_USER\"; ALTER SCHEMA public OWNER TO \"$APP_USER\";" >/dev/null
}

cmd_create() {
  if [ ! -f "$APP_PWFILE" ]; then
    random_secret > "$APP_PWFILE"
    chmod 600 "$APP_PWFILE"
  fi
  app_pw=$(cat "$APP_PWFILE")
  role_exists=$(su_psql -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname = '$APP_USER'")
  if [ "$role_exists" != "1" ]; then
    su_psql -d postgres -c "CREATE ROLE \"$APP_USER\" LOGIN PASSWORD '$app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE" >/dev/null
    echo "Created role $APP_USER"
  fi
  ensure_database "$DEV_DB"
  ensure_database "$TEST_DB"

  env_file="$ROOT_DIR/backend/.env"
  if [ ! -f "$env_file" ]; then
    DB_APP_USER="$APP_USER" \
    DB_APP_PASSWORD="$app_pw" \
    DB_HOST="$HOST" \
    DB_PORT="$PORT" \
    DB_DEV_NAME="$DEV_DB" \
    DB_TEST_NAME="$TEST_DB" \
    python3 - "$ROOT_DIR/.env.example" "$env_file" <<'PYENV'
import os
import sys
from pathlib import Path
from urllib.parse import quote, urlunsplit

os.umask(0o077)

def database_url(database):
    user = quote(os.environ["DB_APP_USER"], safe="")
    password = quote(os.environ["DB_APP_PASSWORD"], safe="")
    host = os.environ["DB_HOST"]
    port = os.environ["DB_PORT"]
    authority = f"{user}:{password}@{host}:{port}"

    return urlunsplit((
        "postgresql",
        authority,
        "/" + quote(database, safe=""),
        "",
        "",
    ))

values = {
    "DATABASE_URL": database_url(os.environ["DB_DEV_NAME"]),
    "TEST_DATABASE_URL": database_url(os.environ["DB_TEST_NAME"]),
}

template = Path(sys.argv[1]).read_text()
lines = []

for line in template.splitlines():
    key = line.partition("=")[0]
    if key in values:
        lines.append(f"{key}={values.pop(key)}")
    else:
        lines.append(line)

lines.extend(f"{key}={value}" for key, value in values.items())

with Path(sys.argv[2]).open("x") as output:
    output.write("\n".join(lines) + "\n")
PYENV
    chmod 600 "$env_file"
    echo "Wrote $env_file with generated local database credentials"
  else
    echo "$env_file already exists; left unchanged"
  fi
}

cmd_reset_test() {
  su_psql -d postgres -c "DROP DATABASE IF EXISTS \"$TEST_DB\" WITH (FORCE)" >/dev/null
  ensure_database "$TEST_DB"
  echo "Recreated $TEST_DB"
}

cmd_reset_db() {
  db="${1:-}"
  case "$db" in
    "" ) echo "Usage: scripts/db.sh reset-db <database>" >&2; exit 1 ;;
    "$DEV_DB" ) echo "Refusing to reset the development database $DEV_DB" >&2; exit 1 ;;
  esac
  printf '%s' "$db" | grep -Eq '^[a-z][a-z0-9_]{0,62}$' || { echo "Invalid database name: $db" >&2; exit 1; }
  su_psql -d postgres -c "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" >/dev/null
  ensure_database "$db"
  echo "Recreated $db"
}

cmd_url() {
  db="${1:-$DEV_DB}"
  printf 'postgres://%s:%s@%s:%s/%s\n' "$APP_USER" "$(cat "$APP_PWFILE")" "$HOST" "$PORT" "$db"
}

case "${1:-}" in
  init) cmd_init ;;
  start) cmd_start ;;
  stop) cmd_stop ;;
  status) cmd_status ;;
  create) cmd_create ;;
  reset-test) cmd_reset_test ;;
  reset-db) cmd_reset_db "${2:-}" ;;
  url) cmd_url "${2:-}" ;;
  psql) su_psql -d "$DEV_DB" ;;
  *) sed -n '2,22p' "$0"; exit 1 ;;
esac
