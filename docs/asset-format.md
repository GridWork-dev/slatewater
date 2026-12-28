# Model format

Each item in the catalogue has three files with the same name:

- `assets-source/blender/<id>.blend`: the editable source
- `assets-source/metadata/<id>.json`: how it stands and what it bumps into
- `public/assets/<id>.glb`: the exported model that the game loads

Lengths are in metres. In the exported file up is +Y, and the fish faces +X. Items that stand on the
ground have their origin at the contact point. Textures are packed into the file, and no decoder is
needed.

## Metadata

```json
{
  "version": 1,
  "assetId": "driftwood",
  "placementClass": "solid",
  "contactAnchor": [0, 0, 0],
  "burialM": 0.004,
  "colliders": [{ "type": "capsule", "start": [0, 0, 0], "end": [0.1, 0, 0], "radius": 0.01 }]
}
```

- `placementClass` is `solid` for stone and wood, `rooted` for plants in the soil, `attached` for
  plants that can sit on stone or wood, and `school` for fish.
- `burialM` is how deep the item sinks into the soil.
- `colliders` are simple shapes in the model's own coordinates, before the item is scaled or turned:
  - `sphere` with `center` and `radius`
  - `box` with `center` and `halfExtents`
  - `capsule` with `start`, `end` and `radius`

Several small capsules describe the driftwood, so its arch stays open. For plants only the root or
stem has a collider, never the leaves.

`npm run assets:check` reads all of this and fails on a missing model, a texture outside the file, a
wrong origin or a broken collider.
