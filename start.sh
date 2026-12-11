#!/usr/bin/env bash
# Spotify Migration Tool launcher for macOS and Linux.
set -euo pipefail
cd "$(dirname "$0")"

PY=""
for candidate in python3 python; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
        PY="$candidate"
        break
    fi
done

if [ -z "$PY" ]; then
    echo "Python 3.9 or newer is required."
    if [ "$(uname)" = "Darwin" ]; then
        echo "Install it from https://www.python.org/downloads/ or with: brew install python"
        open "https://www.python.org/downloads/" 2>/dev/null || true
    else
        echo "Install it with your package manager, e.g.: sudo apt install python3 python3-venv"
    fi
    read -r -p "Press Enter to close..." _ || true
    exit 1
fi

if [ ! -x ".venv/bin/python" ]; then
    echo "First launch: creating the Python environment..."
    "$PY" -m venv .venv
fi

VPY=".venv/bin/python"

# Reinstall dependencies only when requirements.txt changed.
if ! cmp -s requirements.txt .venv/requirements.installed; then
    echo "Installing dependencies..."
    "$VPY" -m pip install --disable-pip-version-check -q -r requirements.txt
    cp requirements.txt .venv/requirements.installed
fi

echo
echo "Keep this window open during the transfer. Close it (or press Ctrl+C) to stop the app."
echo
HOST=127.0.0.1 OPEN_BROWSER=1 exec "$VPY" app.py
