#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
exec .venv/bin/python -m garmin_lab.cli update "$@"
