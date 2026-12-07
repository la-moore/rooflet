# Rooflet

A procedural editor for 3D-printable miniature houses, inspired by Townscaper. You click cells on a lot, and the generator builds the walls, roofs, doors, windows, chimneys and dormers. Each part exports as its own STL, gets printed, and is then assembled: roofs lift off vertically, and windows and doors slot into through-openings with clearance.

Everything runs in the browser with no server: Three.js for the scene, [manifold-3d](https://github.com/elalish/manifold) (WASM) for geometry and booleans, Vue 3 + Tailwind CSS v4 for the UI, TypeScript and Vite.

## Features

- An irregular quad grid sized to the printer bed, with up to 24 cells and 4 storeys.
- Gable, hip and shed roofs, plus removable veranda decks; roof surfaces are built from a weighted straight skeleton.
- A catalog of doors, windows, chimneys, gable windows and dormers; insert density, facade styles, wall relief (brick, stone) and roof relief (tile, metal).
- Optional separate glass panes for printing in clear plastic.
- Assembled and exploded views, plus a shell view without roofs.
- Export of individual STLs or a ZIP set; save and load projects.
- Generation is deterministic per seed; the UI is available in Russian and English.

## Quick start

Requires Node.js 22.18+ and npm.

```sh
npm ci
npm run dev        # http://localhost:5173
```

Controls: left click adds a storey, right click removes the top storey of a column. Two fingers on a trackpad or mouse drag pans, Shift rotates, pinch or wheel zooms to the cursor. The camera never moves on its own; a button brings it back to the model.

## Commands

```sh
npm run dev         # dev server
npm test            # all tests (Vitest, in Node)
npm run test:watch  # tests in watch mode
npm run typecheck   # type check (vue-tsc)
npm run build       # static build into dist/
npm run preview     # preview the build
```

The build uses relative paths (`base: './'`), so it can go on any static host. Serve it over HTTP, not via `file://`: ES modules and WebAssembly won't load otherwise. For a local check, `python3 -m http.server 8000 -d dist` is enough.

## How generation works

A building is a set of cell keys `cellKey(id, level)`. `generate(api, cells, options, rules)` creates a shared context and runs the layers in order:

```
massing → walls → roofGroups → roof → doors → windows → chimney → skylight → dormer → printPrep
```

Each layer is a function `(ctx, layer)` in `src/gen/layers/` that adds to the context: storeys, wall slots, roofs with anchor points, parts and cutters. Each layer has its own random generator seeded from `(seed, layer, cells)`, so results are reproducible. `printPrep` unions the walls and plinth into a single body and checks parts for overlaps.

The layers, their parameters and rules are declared in `src/rules/default.ts`. A rule is `{when: [conditions], apply: action}`: conditions live in `rules/conditions.ts`, and actions are placement functions from the layers, re-exported in `rules/actions.ts`. To add a behavior, you need a condition, an action and a rule entry. The rules panel in the UI is built from this data automatically.

Each insert in the `src/tiles/assets.ts` catalog returns a visible part (`solid`), a seating peg (`peg`) and an opening cutter (`cutter`) that is subtracted from the body or roof. A new kind of window, door or chimney is added to the catalog and to the matching layer's set (`assetSet`).

Create all Manifold objects through `ctx.g` (or `g.track`): the generator deletes them when it finishes, and untracked WASM objects leak.

## Part requirements

These are engineering constraints, and tests enforce them:

- every part is a closed, single-component manifold with positive volume, in millimetres, overlapping no other part;
- roofs lift off vertically and seat into the body with a lip and clearance; the eaves and the lip lie in one plane, which is the print bed;
- windows, doors and dormers print face-down, so their outer face is a single plane, and patterns are made only with grooves and recessed panels;
- peg walls are at least 1 mm thick;
- there are two clearances, both per side: **seat clearance** (default 0 mm) for parts printed in the same plane as their socket: roofs and verandas in the body, glass in frames. **Insert clearance** (default 0.5 mm) for windows, doors, chimney and dormers: they print face-down while their opening stands vertical. Insert clearance only enlarges the opening; the part itself keeps its size;
- defaults: storey height 32 mm, walls 2 mm.

The physical fit still depends on the printer and material, so the clearances are adjustable.

## Tests

```sh
npm test -- tests/geometry.test.mjs                     # one file
npm test -- tests/generation.golden.test.mjs --update   # refresh the geometry baseline
```

- `geometry.stress.test.mjs` sweeps many grids and layouts and checks the invariants of every part. It is the main safety net for geometry changes.
- `generation.golden.test.mjs` compares geometry hashes against `generation.golden.json`. If you changed the geometry on purpose, refresh the baseline with `--update` and describe the change in the PR.
- The remaining files cover the grid, editing, camera, roofs, insert catalog, project format and export.

## Contributing

Before opening a PR, run `npm run typecheck` and `npm test`. Generation must stay deterministic per seed, and the camera must not move on its own when cells are added or removed. Roofs are the most fragile part (`roofGroups.ts`, `roofs.ts`, `skeleton.ts`); check changes there both with the stress test and by eye in the exploded view.

Roadmap: an editor for custom assets with GLB/GLTF/STL import, tower roofs, better valleys and roof joints, procedural decor, and fit checks before export.

