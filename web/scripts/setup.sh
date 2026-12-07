#!/usr/bin/env bash
# One-time setup on a new computer (macOS or Linux; on Windows use WSL).
# Installs packages, starts PostgreSQL in Docker, creates the main and demo databases, and loads dummy data.
# Safe to run again: it never overwrites an existing .env or wipes a database that already has data.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31mSetup stopped: %s\033[0m\n' "$*" >&2; exit 1; }

say "1/6 Checking Node.js and Docker"
command -v node >/dev/null || fail "Node.js is not installed. Install Node 20 or newer from https://nodejs.org"
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 20 ] || fail "Node $NODE_MAJOR found; Node 20 or newer is needed."
command -v docker >/dev/null || fail "Docker is not installed. Install Docker Desktop from https://www.docker.com/products/docker-desktop"
docker info >/dev/null 2>&1 || fail "Docker is installed but not running. Open Docker Desktop and try again."
echo "Node $(node -v), $(docker --version)"

say "2/6 Settings file (web/.env)"
FRESH_ENV=0
if [ -f .env ]; then
  echo ".env already exists; leaving it as it is."
else
  cp .env.example .env
  node -e '
    const fs = require("fs"), crypto = require("crypto");
    let s = fs.readFileSync(".env", "utf8");
    s = s.replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET="${crypto.randomBytes(32).toString("base64")}"`);
    s = s.replace(/^AUTH_DEV_ADMIN=.*$/m, `AUTH_DEV_ADMIN="admin@example.edu"`);
    fs.writeFileSync(".env", s);
  '
  FRESH_ENV=1
  echo "Created .env from .env.example (dummy data mode, local admin admin@example.edu)."
fi

say "3/6 Installing packages (a few minutes the first time)"
npm install --no-fund --no-audit

say "4/6 Starting PostgreSQL in Docker"
docker compose up -d db
for i in $(seq 1 30); do
  docker compose exec -T db pg_isready -U comp523 >/dev/null 2>&1 && break
  [ "$i" -eq 30 ] && fail "PostgreSQL did not start. Check Docker Desktop."
  sleep 1
done
if ! docker compose exec -T db psql -U comp523 -d scheduling -tAc "select 1 from pg_database where datname='scheduling_demo'" | grep -q 1; then
  docker compose exec -T db createdb -U comp523 scheduling_demo
fi
echo "Databases ready: scheduling (main) and scheduling_demo (demo)."

say "5/6 Setting up the main database"
npx prisma migrate deploy
if [ "$FRESH_ENV" -eq 1 ]; then
  npx prisma db seed
else
  echo "Existing .env: main database left as it is (run 'npm run db:seed' yourself to reload it)."
fi

say "6/6 Loading the demo database (dummy data only)"
npm run demo:reset

say "Done."
cat <<'EOF'
Try it with dummy data:   npm run demo        then open http://localhost:3000
Reset the dummy data:     npm run demo:reset
Use real data:            see HANDOFF.md, "Connect the real data"
EOF
