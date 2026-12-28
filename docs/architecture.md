# How the code is organised

React draws the interface. React Three Fiber and Three.js draw the aquarium. Zustand holds the open
tank and the editor state. The rules for growth, health and the client job are plain TypeScript
functions without any drawing code, so the unit tests can run them directly.

| Folder | What it does |
| --- | --- |
| `src/app/` | Starts the app, catches errors and writes the recovery copy |
| `src/ui/` | Panels, buttons, themes and the photo journal |
| `src/state/` | The open tank, selection, undo history, pause rules and display settings |
| `src/domain/` | The saved tank format, its checks and the upgrade from older versions |
| `src/persistence/` | Reading and writing saves in IndexedDB |
| `src/rendering/` | Tank, room, water, cameras, fish movement and photo capture |
| `src/editor/` | Placement checks, plants fixed to stones or wood, and soil shaping |
| `src/observation/` | Before and after photos |
| `src/simulation/` | Growth and health |
| `src/content/` | The item catalogue, rooms, backgrounds and the client job |
| `src/dev/` | Test hooks, loaded only in development with `?qa` in the address |

## Pixel look

The canvas is drawn at one half, one third or one quarter of the window size and enlarged without
smoothing. The interface is normal HTML on top, so text stays sharp. While time is paused, a new
frame is drawn only when something changes.

## Time

A tank ages only in Observe, while the tab is visible and nothing is paused. Only the open tank ages.
Saved tanks do not catch up later. Undo brings back the layout but keeps the elapsed time, the health
and a delivered job.

## Placing things

Dragging is a guided lift: an item can pass over others, and only the final spot is checked. The
preview uses the same check as the final placement, so what you see is what you get. Rapier tests the
item's simple collision shapes against the others; it does not run gravity. Leaves may overlap, but
roots and stems may not go through stone or wood. New plants also reserve room for their full size.

A plant fixed to a stone or a piece of driftwood stores its position relative to that support and
moves with it. Each drag or brush stroke is one undo step, and Escape cancels it.

## Saves

- Named tanks are written only when you press Save, or when you deliver the job.
- One separate recovery copy is written 1.5 seconds after the last change, and at least every
  10 seconds during play.
- Photos have their own database.

Every document is checked with Zod when it is read. Versions 1 and 2 of the tank format are upgraded
to version 3; newer versions are refused. Saves belong to one browser and one address, so
`127.0.0.1:5173` and `localhost:5173` do not share tanks. Two open tabs are not kept in step.
