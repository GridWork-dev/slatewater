# Making the models

You only need this to change the models. The game runs with the exported files that are already here.

The scripts need [Blender](https://www.blender.org) 5.2. They use the `blender` command if there is
one, then the usual macOS location. Set `BLENDER_BIN` for any other place.

```sh
npm run assets:build      # export every .blend file, clean, check and render the thumbnails
npm run assets:check      # check the exported models without Blender
npm run assets:roundtrip  # prove that an edit in a .blend file reaches the exported model
bash tools/assets/build-room.sh  # export the studio room only
```

`assets:build` never changes a `.blend` file. It opens each one in its own background Blender, joins
temporary copies by material, exports them to `output/`, cleans them with glTF Transform and writes
the result to `public/assets/`. The measured size of each model goes to
`src/content/asset-manifest.json`, which the game uses to place things.

## Making the sources again

These commands overwrite the `.blend` files, including any edit made by hand:

```sh
blender --background --factory-startup --python tools/assets/author-botanical-plants.py -- all
blender --background --factory-startup --python tools/assets/author-botanical-fish.py
blender --background --factory-startup --python tools/assets/author-studio-room.py
for item in river-stone slate-stone driftwood; do
  HARDSCAPE_ASSET=$item blender --background --factory-startup --python tools/assets/author-botanical-hardscape.py
done
```

Blender writes a folder path from your computer into every `.blend` file it saves. Check for that
before you share one.

See [the model format](../../docs/asset-format.md) for units, origins and collision shapes.
