# Where the assets come from

Every model and texture in this repository was made for this project. It uses no
downloaded models, photographs or third-party textures.

| Files | How they were made |
| --- | --- |
| `assets-source/blender/{anubias,cryptocoryne,vallisneria}.blend` | `tools/assets/author-botanical-plants.py` |
| `assets-source/blender/{driftwood,river-stone,slate-stone}.blend` | `tools/assets/author-botanical-hardscape.py` |
| `assets-source/blender/neon-tetra.blend` | `tools/assets/author-botanical-fish.py` |
| `assets-source/blender/environments/studio-room.blend` | `tools/assets/author-studio-room.py` |
| `public/assets/*.glb`, `public/assets/environments/*.glb` | Exported from those sources with `npm run assets:build` |
| `public/assets/thumbnails/*.png` | Rendered from the exported models by `tools/assets/render-thumbnails.py` |
| `docs/media/*` | Screenshots and one recording of the running game |

The scripts build the shapes in Blender and paint the small textures pixel by pixel. Running them
again with Blender 5.2.1 gives models with the same triangle counts, file sizes and bounds as the ones
here. AI agents wrote the scripts under the owner's direction.

The look was planned with AI-generated concept pictures. They are not part of this repository, and
nothing in the game was cut from them.

[ASSETS.json](../ASSETS.json) lists every asset file with its checksum. All of them are under the
[MIT licence](../LICENSE). The only third-party asset is the Pixelify Sans font, which is installed
from npm and covered in the [third-party notices](../THIRD-PARTY-NOTICES.md).
