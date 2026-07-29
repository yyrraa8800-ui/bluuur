#!/usr/bin/env bash
# Assembles the Orion/Safari-compatible extension zip.
# Layout mirrors the repo so popup.html's relative paths keep working.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build:orion

STAGE=$(mktemp -d)
mkdir -p "$STAGE/dist" "$STAGE/src"
cp manifest-orion.json "$STAGE/manifest.json"
cp dist/content-compat.js "$STAGE/dist/"
cp src/background-compat.js src/popup.html src/popup.js src/translations.js "$STAGE/src/"
cp -r src/assets "$STAGE/src/assets"

VERSION=$(node -e "console.log(require('./manifest-orion.json').version)")
OUT="HaramBlur-Orion-v$VERSION.zip"
rm -f "$OUT"
(cd "$STAGE" && zip -qr - .) > "$OUT"
rm -rf "$STAGE"
echo "packaged $OUT"
