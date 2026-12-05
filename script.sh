#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi

source ".venv/bin/activate"

pip install --upgrade pip pip-tools
pip-sync .requirements/requirements.txt

if [ ! -f "src/.env" ] && [ -f "src/.env.example" ]; then
  cp "src/.env.example" "src/.env"
fi

if [ ! -f "devF/.env" ] && [ -f "devF/.env.example" ]; then
  cp "devF/.env.example" "devF/.env"
fi

python src/manage.py migrate --noinput

if [ ! -d "devF/node_modules" ]; then
  npm --prefix devF install
fi

BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  echo "\nshutting down servers..."
  if [ -n "$FRONTEND_PID" ] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
}

trap cleanup EXIT INT TERM

python src/manage.py runserver 127.0.0.1:8000 &
BACKEND_PID=$!

npm --prefix devF run dev &
FRONTEND_PID=$!

echo "backend running at  http://127.0.0.1:8000 (PID: $BACKEND_PID)"
echo "frontend running at http://localhost:5173  (PID: $FRONTEND_PID)"
echo "press Ctrl+C to stop both servers"

wait "$BACKEND_PID" "$FRONTEND_PID"
