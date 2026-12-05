#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PYTHON_BIN="${ROOT_DIR}/.venv/bin/python"

if [[ ! -x "${PYTHON_BIN}" ]]; then
  PYTHON_BIN="python3"
fi

BACK_HOST="${BACKEND_HOST:-127.0.0.1}"
BACK_PORT="${BACKEND_PORT:-8000}"
FRONT_PORT="${FRONTEND_PORT:-5173}"
STARTED_BACK=0

cleanup() {
  trap - INT TERM EXIT
  if [[ "${STARTED_BACK}" -eq 1 && -n "${BACK_PID:-}" ]]; then
    kill "${BACK_PID}" 2>/dev/null || true
  fi
  if [[ -n "${FRONT_PID:-}" ]]; then
    kill "${FRONT_PID}" 2>/dev/null || true
  fi
}
trap cleanup INT TERM EXIT

port_in_use() {
  local port="$1"
  local hosts_csv="${2:-127.0.0.1,::1}"
  node -e '
    const net = require("net");
    const port = Number(process.argv[1]);
    const hosts = process.argv[2].split(",").filter(Boolean);
    (async () => {
      for (const host of hosts) {
        const busy = await new Promise((resolve) => {
          const s = net.createServer();
          s.once("error", (err) => resolve(err.code === "EADDRINUSE"));
          s.listen(port, host, () => s.close(() => resolve(false)));
        });
        if (busy) process.exit(0);
      }
      process.exit(1);
    })();
  ' "$port" "$hosts_csv"
}

check_django_up() {
  "${PYTHON_BIN}" -c "
import urllib.request, json, sys
try:
    with urllib.request.urlopen('http://${BACK_HOST}:${BACK_PORT}/', timeout=1.5) as r:
        data = json.loads(r.read().decode())
        sys.exit(0 if data.get('func') == 'core' else 1)
except Exception:
    sys.exit(1)
"
}

"${PYTHON_BIN}" "${ROOT_DIR}/src/manage.py" migrate --noinput
"${PYTHON_BIN}" "${ROOT_DIR}/src/manage.py" seed_demo

if check_django_up; then
  echo "Reusing existing Django backend at http://${BACK_HOST}:${BACK_PORT}"
elif port_in_use "${BACK_PORT}" "${BACK_HOST}"; then
  echo "ERROR: Port ${BACK_PORT} is already in use by another process. Stop it or set BACKEND_PORT=<port>." >&2
  exit 1
else
  "${PYTHON_BIN}" "${ROOT_DIR}/src/manage.py" runserver "${BACK_HOST}:${BACK_PORT}" &
  BACK_PID=$!
  STARTED_BACK=1

  ready=0
  for _ in $(seq 1 30); do
    if ! kill -0 "${BACK_PID}" 2>/dev/null; then
      echo "ERROR: Django backend exited unexpectedly during startup." >&2
      exit 1
    fi
    if check_django_up; then
      ready=1
      break
    fi
    sleep 0.5
  done

  if [[ "${ready}" -ne 1 ]]; then
    echo "ERROR: Django backend did not become ready on http://${BACK_HOST}:${BACK_PORT}." >&2
    exit 1
  fi
fi

if port_in_use "${FRONT_PORT}" "127.0.0.1,::1,0.0.0.0"; then
  echo "WARNING: Port ${FRONT_PORT} is already in use (possibly an older dev server). Searching for a free port..." >&2
  while port_in_use "${FRONT_PORT}" "127.0.0.1,::1,0.0.0.0"; do
    FRONT_PORT=$((FRONT_PORT + 1))
  done
fi

VITE_BACKEND_URL="http://${BACK_HOST}:${BACK_PORT}" \
  npm --prefix "${ROOT_DIR}/devF" run dev -- --host --port "${FRONT_PORT}" --strictPort &
FRONT_PID=$!

echo ""
echo "Backend:  http://${BACK_HOST}:${BACK_PORT}"
echo "Frontend: http://localhost:${FRONT_PORT}  (or http://127.0.0.1:${FRONT_PORT})"
echo ""

if [[ "${STARTED_BACK}" -eq 1 ]]; then
  wait -n "${BACK_PID}" "${FRONT_PID}"
else
  wait "${FRONT_PID}"
fi
