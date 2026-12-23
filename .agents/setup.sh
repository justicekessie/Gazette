#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

find_pg_bin() {
  if command -v pg_ctl >/dev/null 2>&1; then
    dirname "$(command -v pg_ctl)"
    return 0
  fi
  local candidate
  candidate="$(find /usr/lib/postgresql -maxdepth 2 -type d -name bin 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$candidate" ] && [ -x "$candidate/pg_ctl" ]; then
    echo "$candidate"
    return 0
  fi
  return 1
}

PG_BIN="$(find_pg_bin || true)"
if [ -z "$PG_BIN" ]; then
  if command -v apt-get >/dev/null 2>&1; then
    if command -v sudo >/dev/null 2>&1; then
      sudo apt-get update -qq
      sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql
    else
      apt-get update -qq
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql
    fi
    PG_BIN="$(find_pg_bin)"
  else
    echo "PostgreSQL is required but was not found on PATH." >&2
    exit 1
  fi
fi

# Start a user-owned local PostgreSQL cluster if nothing is already listening on localhost:5432.
if ! "$PG_BIN/pg_isready" -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
  PG_DATA="${HOME}/.local/share/pgdata"
  PG_SOCK="${HOME}/.local/run/postgresql"
  mkdir -p "$(dirname "$PG_DATA")" "$PG_SOCK"

  if [ ! -f "$PG_DATA/PG_VERSION" ]; then
    "$PG_BIN/initdb" -D "$PG_DATA" --auth=trust --encoding=UTF8 --no-instructions
  fi

  "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "${HOME}/.local/share/postgres.log" \
    -o "-k $PG_SOCK -h 127.0.0.1 -p 5432" start
fi

# Ensure the local dev role and database matching web/.env.example exist.
"$PG_BIN/psql" -h 127.0.0.1 -p 5432 -d postgres -tc "SELECT 1 FROM pg_roles WHERE rolname='gazette'" | grep -q 1 \
  || "$PG_BIN/psql" -h 127.0.0.1 -p 5432 -d postgres -c "CREATE ROLE gazette LOGIN PASSWORD 'gazette' CREATEDB"

"$PG_BIN/psql" -h 127.0.0.1 -p 5432 -d postgres -tc "SELECT 1 FROM pg_database WHERE datname='gazette'" | grep -q 1 \
  || "$PG_BIN/psql" -h 127.0.0.1 -p 5432 -d postgres -c "CREATE DATABASE gazette OWNER gazette"

cd "$REPO_ROOT/web"

if [ ! -f .env ]; then
  SECRET="$(openssl rand -hex 32)"
  sed "s|^APP_SECRET=.*|APP_SECRET=\"$SECRET\"|" .env.example > .env
fi

npm ci --no-audit --no-fund
npm run db:migrate
SEED_DEMO_DATA=true npx tsx prisma/seed.ts --on-deploy
