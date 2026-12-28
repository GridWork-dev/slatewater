#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BLENDER_BIN="${BLENDER_BIN:-$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)}"
SOURCE="$ROOT/assets-source/blender"
PROOF="$ROOT/output/assets-roundtrip-proof"
BASELINE="$PROOF/baseline"
EDITED="$PROOF/edited"
FIXTURE="$PROOF/fixture-sources"
ASSET_IDS=(anubias cryptocoryne vallisneria river-stone slate-stone driftwood neon-tetra)
[[ -x "$BLENDER_BIN" ]] || { echo "Blender not found at $BLENDER_BIN" >&2; exit 1; }
rm -rf "$PROOF"
mkdir -p "$BASELINE/raw" "$EDITED/raw" "$FIXTURE"
for id in "${ASSET_IDS[@]}"; do cp "$SOURCE/$id.blend" "$FIXTURE/$id.blend"; done
SOURCE_BEFORE="$(shasum "$SOURCE"/*.blend | shasum)"
ASSET_SOURCE_DIR="$SOURCE" ASSET_RAW_DIR="$BASELINE/raw" \
  "$BLENDER_BIN" --background --factory-startup --python "$ROOT/tools/assets/export-existing-blends.py"
ROUNDTRIP_FIXTURE_BLEND="$FIXTURE/anubias.blend" \
  "$BLENDER_BIN" --background --factory-startup --python "$ROOT/tools/assets/roundtrip-edit-fixture.py"
ASSET_SOURCE_DIR="$FIXTURE" ASSET_RAW_DIR="$EDITED/raw" \
  "$BLENDER_BIN" --background --factory-startup --python "$ROOT/tools/assets/export-existing-blends.py"
SOURCE_AFTER="$(shasum "$SOURCE"/*.blend | shasum)"
[[ "$SOURCE_BEFORE" == "$SOURCE_AFTER" ]] || { echo "ERROR: real source blend changed during proof" >&2; exit 1; }
node "$ROOT/tools/assets/verify-roundtrip.mjs" "$BASELINE/raw/anubias.glb" "$EDITED/raw/anubias.glb"
echo "PASS: real sources stayed unchanged; edited fixture changed exported anubias."
