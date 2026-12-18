#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if [[ ! -x .venv/bin/python ]]; then
  python3 -m venv .venv
fi
if [[ ! -f .venv/.installed || pyproject.toml -nt .venv/.installed ]]; then
  .venv/bin/python -m pip install -e .
  touch .venv/.installed
fi
if [[ ! -f web/dist/index.html ]] || find web/src web/index.html web/vite.config.ts web/tsconfig.json web/package.json web/pnpm-lock.yaml -newer web/dist/index.html -print -quit | grep -q .; then
  (
    cd web
    if command -v pnpm >/dev/null; then
      pnpm install --frozen-lockfile
      pnpm run build
    elif command -v npm >/dev/null; then
      npm install --no-package-lock
      npm run build
    else
      echo "Install Node.js with pnpm or npm to build the interface." >&2
      exit 1
    fi
  )
fi
echo "Garmin Lab  http://127.0.0.1:8000"
exec .venv/bin/python -m uvicorn garmin_lab.api:app --host 127.0.0.1 --port 8000 --no-access-log
