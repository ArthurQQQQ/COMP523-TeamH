#!/usr/bin/env bash
# Set up the fictional local demo. Run from the repository root with npm run setup.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { printf '\nSetup stopped: %s\n' "$*" >&2; exit 1; }
demo_compose() { COMP523_RUNTIME_ENV_FILE=.env.example docker compose -p comp523-client-demo "$@"; }

command -v node >/dev/null || fail "Install Node.js 22 or newer."
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 22 ] || fail "Node.js 22 or newer is required."
node scripts/demo-db.mjs validate

if [ -z "${COMP523_DEMO_DATABASE_URL:-}" ]; then
  command -v docker >/dev/null || fail "Install Docker Desktop or point COMP523_DEMO_DATABASE_URL to a new local PostgreSQL demo database."
  DOCKER_ENDPOINT=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null)}
  case "$DOCKER_ENDPOINT" in
    unix://*|npipe://*) ;;
    *) fail "Select a local Docker context to start the demo database." ;;
  esac
  docker info >/dev/null 2>&1 || fail "Start Docker Desktop and try again."
  printf '\nStarting the local PostgreSQL service.\n'
  demo_compose up -d db
  for attempt in $(seq 1 30); do
    if demo_compose exec -T db pg_isready -U comp523 -d postgres >/dev/null 2>&1; then break; fi
    [ "$attempt" -lt 30 ] || fail "PostgreSQL did not become ready."
    sleep 1
  done
  if ! demo_compose exec -T db psql -U comp523 -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'scheduling_demo'" | grep -Fxq 1; then
    demo_compose exec -T db createdb -U comp523 scheduling_demo
  fi
fi

printf '\nInstalling the pinned dependencies.\n'
npm ci --no-fund --no-audit

printf '\nPreparing the isolated demo database.\n'
node scripts/demo-db.mjs setup

printf '\nRun npm run demo from the repository root and open http://localhost:3000/demo.\n'
