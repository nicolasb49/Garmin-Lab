#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
url=http://127.0.0.1:8000
name=local.garmin-lab
agent="gui/$UID/$name"
plist="$HOME/Library/LaunchAgents/$name.plist"
loaded() { launchctl print "$agent" >/dev/null 2>&1; }
running() { curl -fs -o /dev/null --max-time 2 "$url"; }
unload() {
  launchctl bootout "$agent" 2>/dev/null || true
  while loaded; do sleep 0.2; done
}
if [[ "${1:-}" == autostart-off ]]; then
  unload
  rm -f "$plist"
  echo "Garmin Lab no longer starts at login."
  exit
elif [[ -n "${1:-}" && "$1" != autostart && "$1" != login ]]; then
  echo "Usage: ./start.sh [autostart | autostart-off]" >&2
  exit 2
elif [[ "${1:-}" == autostart ]] && running && ! loaded; then
  echo "Garmin Lab is already running. Stop it with Ctrl+C, then try again." >&2
  exit 1
fi
if [[ ! -x .venv/bin/python ]]; then
  python3 -m venv .venv
fi
if [[ ! -f .venv/.installed || pyproject.toml -nt .venv/.installed ]]; then
  .venv/bin/python -m pip install -e .
  touch .venv/.installed
fi
# At login Node may not be on the path, so an existing interface is kept.
if [[ ! -f web/dist/index.html ]] || { [[ "${1:-}" != login ]] && find web/src web/index.html web/vite.config.ts web/tsconfig.json web/package.json web/pnpm-lock.yaml -newer web/dist/index.html -print -quit | grep -q .; }; then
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
if [[ "${1:-}" == autostart ]]; then
  # macOS then runs this script with "login" and no terminal.
  mkdir -p private "$HOME/Library/LaunchAgents"
  rm -f "$plist"
  plutil -create xml1 "$plist"
  plutil -insert Label -string "$name" "$plist"
  plutil -insert ProgramArguments -json '["/bin/bash"]' "$plist"
  plutil -insert ProgramArguments.1 -string "$PWD/start.sh" "$plist"
  plutil -insert ProgramArguments.2 -string login "$plist"
  plutil -insert RunAtLoad -bool true "$plist"
  plutil -insert StandardOutPath -string "$PWD/private/server.log" "$plist"
  plutil -insert StandardErrorPath -string "$PWD/private/server.log" "$plist"
  unload
fi
if [[ "${1:-}" != login && -f "$plist" ]]; then
  # Restarting also picks up new code.
  if loaded; then
    launchctl kickstart -k "$agent"
  else
    launchctl bootstrap "gui/$UID" "$plist"
  fi
  for _ in {1..60}; do
    sleep 0.5
    if running; then
      echo "Garmin Lab runs in the background and starts at login  $url"
      exit
    fi
  done
  echo "Garmin Lab did not start. See private/server.log" >&2
  exit 1
fi
echo "Garmin Lab  $url"
exec .venv/bin/python -m uvicorn garmin_lab.api:app --host 127.0.0.1 --port 8000 --no-access-log
