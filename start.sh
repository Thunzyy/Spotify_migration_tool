#!/usr/bin/env bash
# Spotify Migration launcher for macOS and Linux.
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
    echo "Node.js is required (version 20 or newer)."
    if [ "$(uname)" = "Darwin" ]; then
        echo "Install the LTS version from https://nodejs.org or with: brew install node"
        open "https://nodejs.org" 2>/dev/null || true
    else
        echo "Install it with your package manager, or from https://nodejs.org"
    fi
    read -r -p "Press Enter to close..." _ || true
    exit 1
fi

exec node scripts/launch.mjs
