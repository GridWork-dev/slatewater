#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BLENDER_BIN="${BLENDER_BIN:-$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)}"
STAGE="$ROOT/output/assets"
RAW="$STAGE/raw-glb"
DEST="$ROOT/public/assets"
SOURCE="$ROOT/assets-source/blender"
ASSET_IDS=(anubias cryptocoryne vallisneria river-stone slate-stone driftwood neon-tetra)
[[ -x "$BLENDER_BIN" ]] || { echo "Blender not found at $BLENDER_BIN (set BLENDER_BIN to override)" >&2; exit 1; }
for asset_id in "${ASSET_IDS[@]}"; do
  [[ -f "$SOURCE/$asset_id.blend" ]] || { echo "Missing editable source: $SOURCE/$asset_id.blend. See tools/assets/README.md to make it again." >&2; exit 1; }
done
rm -rf "$STAGE"
mkdir -p "$RAW" "$DEST"
ASSET_SOURCE_DIR="$SOURCE" ASSET_RAW_DIR="$RAW" \
  "$BLENDER_BIN" --background --factory-startup --python "$ROOT/tools/assets/export-existing-blends.py"
node "$ROOT/tools/assets/optimize-glbs.mjs" "$RAW" "$DEST"
node "$ROOT/tools/assets/validate-glbs.mjs" "$DEST" --manifest "$ROOT/src/content/asset-manifest.json"
for file in "$DEST"/*.glb; do
  npx --no-install gltf-transform validate "$file"
done
"$BLENDER_BIN" --background --factory-startup --python "$ROOT/tools/assets/render-thumbnails.py"
if [[ -f "$ROOT/assets-source/blender/environments/studio-room.blend" ]]; then
  bash "$ROOT/tools/assets/build-room.sh"
fi
