# Slatewater

A small browser game about building a planted freshwater aquarium in pixel-art 3D.

**[Play it in your browser](https://gridwork-dev.github.io/slatewater/)** (on a computer, with a mouse)

![A planted tank on a studio desk, with a school of small fish](docs/media/observe.png)

You shape the soil, place stones, driftwood, plants and a school of fish, then switch to the
viewing mode and watch the plants grow. One client asks for a tank for their reception desk. A
sandbox lets you build whatever you like.

**Status:** Finished first version. You can play it from start to finish. No more work is planned.

## Run locally

You need [Node.js](https://nodejs.org) 22 (22.12 or later), 24 or 26, and a desktop browser with
WebGL 2.

```sh
git clone https://github.com/GridWork-dev/slatewater.git
cd slatewater
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. There is no account. The game makes no requests to other sites, and your
tanks are saved in your own browser.

## How to play

![Placing plants on the soil bed, then watching the finished tank](docs/media/clip.gif)

**The first job, in about a minute:** New client tank, then **Edit** > **Plants**. Press **Place** on
Cryptocoryne and click on free ground; do this twice, away from the stone and the wood. Press
**Observe** and wait until the clock shows 0:30. Open **Brief** and press **Deliver**.

The longer way:

1. Pick **New client tank** or **New sandbox**.
2. Press **Edit**. On the **Shelf**, choose an item and click in the tank, or drag it in.
3. Shape the ground under **Substrate** with the raise, lower and smooth brushes.
4. Press **Observe**. Time only runs here. Plants grow over about 10 to 20 minutes; **2×** and **4×**
   speed that up.
5. Press **Tend** when the health falls. In the relaxed mode a tank never dies. In the
   aquarist mode, which you can pick in Settings, it can.
6. Open **Brief** to see what the client wants, and deliver the tank to unlock another plant.

| Action | Control |
| --- | --- |
| Place or select | Left click |
| Move an item | Drag it |
| Turn the camera | Right drag, or left drag on an empty spot |
| Move the camera sideways | Middle drag |
| Zoom | Mouse wheel |
| Undo, redo | Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z |
| Remove the selected item | Delete or Backspace |
| Cancel, or close a panel | Escape |

![Edit mode: the shelf on the left, the tank in the middle, camera views on the right](docs/media/edit.png)

**Tank photos** in Observe keeps a before and after picture from the same viewpoint:

![The photo panel: the same tank when planted and after 21 minutes of tank time](docs/media/growth.png)

## What works and what does not

Works:

- Building: seven items, three soil materials, four camera views, undo and redo, and a check that
  items do not overlap.
- Growth, health, one client job with a bonus, and one plant to unlock.
- Named saves, plus a recovery copy if you close the tab too early.
- Light and dark interface, three rooms and three tank backgrounds.

Does not work, or was never built:

- One client job only. There is no money, no wider campaign and no sound.
- Desktop only. On a phone the tank is tiny and parts of the interface are cut off.
- In a window narrower than about 1250 pixels the speed buttons are hidden.
- The full browser tests run in Chromium. In Firefox and in WebKit, the engine behind Safari, only
  starting a tank, the shelf and the editor were tried. Speed on slower laptops was never measured.
- The left wall of the studio room ends early and shows a plain colour.

## How it is built

TypeScript, React and Three.js (through React Three Fiber), built with Vite. The world is drawn at a
low resolution and enlarged without smoothing, which gives the pixel look; the text stays sharp.
Rapier checks for overlaps. The models are made by Blender scripts that are part of this repository.

- [How the code is organised](docs/architecture.md)
- [How the models are made](tools/assets/README.md) and [their file format](docs/asset-format.md)
- [Where every asset comes from](assets-source/ASSET_PROVENANCE.md)
- [Sources for the real species](docs/species-references.md)

The first line checks types, runs the unit tests and builds the game. The second checks the seven models.
The third is needed once, before the browser tests.

```sh
npm run check
npm run assets:check
npx playwright install chromium
npm run test:browser
```

## About this project

Built in September 2026 over about one day. This public repository starts from a clean snapshot, so
the original commit history is not here.

AI agents wrote most of the code, under my direction. That includes the scripts that make the models.

## Licence

[MIT](LICENSE), for the code and for the project's own models, textures and pictures. The built game
also contains other people's open-source work, such as the Pixelify Sans font; see
[third-party notices](THIRD-PARTY-NOTICES.md).
