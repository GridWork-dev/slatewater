#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BLENDER_BIN="${BLENDER_BIN:-$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)}"
RAW="$ROOT/output/studio-assets/raw"
DEST="$ROOT/public/assets/environments"
mkdir -p "$RAW" "$DEST"
ASSET_EXPORT_IDS=studio-room ASSET_SOURCE_DIR="$ROOT/assets-source/blender/environments" ASSET_RAW_DIR="$RAW" \
  "$BLENDER_BIN" --background --factory-startup --python "$ROOT/tools/assets/export-existing-blends.py"
node "$ROOT/tools/assets/optimize-glbs.mjs" "$RAW" "$DEST" --preserve-origin
npx --no-install gltf-transform validate "$DEST/studio-room.glb"
