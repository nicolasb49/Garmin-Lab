#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo "Bitte zuerst installieren: python3 -m venv .venv && .venv/bin/python -m pip install -r requirements-lock.txt"
  exit 1
fi
if ! .venv/bin/python -m garmin_lab.cli update; then
  echo "Importhinweise vorhanden. Details im Dashboard unter Datenqualität."
fi
exec .venv/bin/python -m streamlit run app.py --server.address 127.0.0.1
