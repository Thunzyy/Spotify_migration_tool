#!/usr/bin/env bash
# Spotify Migration launcher for macOS and Linux.
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v npm >/dev/null 2>&1 || ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1)' 2>/dev/null; then
    echo "Node.js 22.13 or newer with npm is required."
    if [ "$(uname)" = "Darwin" ]; then
        echo "Install the LTS version from https://nodejs.org or with: brew install node"
        open "https://nodejs.org" 2>/dev/null || true
    else
        echo "Install it with your package manager, or from https://nodejs.org"
    fi
    read -r -p "Press Enter to close..." _ || true
    exit 1
fi

exec node src/server/launch.mjs
