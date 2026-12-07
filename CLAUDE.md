# CLAUDE.md

## Project

Rooflet: a procedural editor for miniature houses that runs only in the browser (Townscaper-inspired). The user clicks cells on a grid. The generator builds the walls, roofs, doors, windows, chimneys, dormers and gable windows. **Every part is meant to be 3D-printed on its own and then assembled.** Printability is an engineering requirement, not a nice-to-have. The look is cozy stylized miniatures with real geometry for all relief (no textures/shaders). Variation is rule-based and deterministic per seed.

Stack: Three.js (view), `manifold-3d` WASM (all solids/booleans), Vue 3 + Tailwind v4 (UI), TypeScript ES modules, Vite. Generation runs in a Web Worker. UI strings and README are in Russian; `src/i18n.ts` uses the Russian text as the key and adds an English translation.

## Commands

Node 22.18+, npm.

```sh
npm ci
npm run dev        # http://localhost:5173
npm test           # Vitest, all suites (Node)
npm run typecheck  # vue-tsc
npm run build      # static dist/ (base './'); serve over HTTP, never file://
npm test -- tests/geometry.test.mjs                     # one file
npm test -- tests/generation.golden.test.mjs --update   # refresh geometry hashes
```

`tests/geometry.stress.test.mjs` sweeps many grids and layouts. It checks that every part is a single non-empty `NoError` manifold and overlaps no other part. It is the main regression net for geometry changes. After any substantial change, check the geometry, export, overlaps and rebuild behavior.

## Printing invariants (enforced by tests)

- Each exported part is closed, manifold, one component, positive volume, real millimetres, and overlaps no other part.
- Defaults: wall height 32, wall 2. The cell side is about 32 mm. The floor is 2 mm (`FLOOR`). There are two clearances per side. `seatGap` (UI «Зазор посадки», default 0, range 0–0.5) is for fits printed in the same plane as their socket: roof/deck lips into the body, glass into frames. `gap` (UI «Зазор вставок», default 0.5, range 0–1) is for inserts printed in another orientation: windows, doors, gable windows, chimney, dormers. `generate` clamps both to at least `MIN_GAP` = 0.01 so coincident faces don't produce boolean slivers. Library callers that pass only `gap` get the same `seatGap`.
- Roofs lift off vertically. Each has a seating lip (`LIP_DEPTH`) that goes into the body with `seatGap` clearance, and roof skin `SKIN` = 2. The eaves and the bottom of the lip lie in one horizontal plane: that is the print bed.
- Inserts sit in through-openings with `gap` clearance. The insert itself never depends on `gap`: only its cutter grows by `gap` per side. Window and door pegs are frames with walls at least `minPegWall` = 1 mm thick, so a window's light opening is 2 mm smaller than its nominal size. The face frame (rim 1.2) covers the widened hole.
- Windows, doors and dormers print **face-down**: the outer face must stay one flat plane and nothing may protrude. Patterns are grooves 0.6 wide and 0.5 deep, recessed panels, and rails in the face plane.
- Holes for roof inserts (chimney, dormer) get a 1.2 mm sleeve (`ROOF_SLEEVE`) down to the roof's bottom plane, so they don't hang in the roof cavity.
- Generation is deterministic per seed. Never let the camera move automatically on add/remove; it recenters only from its button.

## Architecture

**Grid and editing** (`src/gen/grid.ts`, `gridEditing.ts`, re-exported by `quadGrid.ts`): the lot is an irregular quad grid. The app builds it from the print area (`printArea.ts` → `rectangularGrid` with seed and curvature). `generate` falls back to `irregularGrid({seed})`, and tests often use `squareGrid(7)`. Each cell has a `poly` and 4 `neighbors` (shared-edge adjacency; index = side). A building is a `Set` of `cellKey(id, level)` → `"id"` / `"id,level"`. `MAX_CELLS = 24` and `MAX_LEVEL = 3` (four storeys). `editColumn` adds or removes the top storey of a column and keeps vertical support and a connected base. Ground cells may touch only at a vertex; the body then gets a bridge there. Changing the seed clears the lot.

**Pipeline** (`src/gen/pipeline.ts`): `generate(api, cells, options, rules)` builds a shared `ctx` and runs the layers in `defaultRules` order:
`massing → walls → roofGroups → roof → doors → windows → chimney → skylight → dormer → printPrep`.
Each layer is a function `(ctx, layer)` in `src/gen/layers/` that changes `ctx` (`storeys`, `parts`, per-storey `cuts`, `slots`, `roofs`, `anchors`…). Each layer gets its own `ctx.random` from `(seed, layer id, cells)`. `serialize` returns mesh arrays plus `status`, `volume`, component `count`, and a `debug` object that tests inspect. `generationWorker.ts` / `generationClient.ts` run it off the main thread.

**Geometry helpers** (`src/gen/solid.ts`): `geometry(api, tracked, grid)` wraps Manifold/CrossSection ops and **tracks every object**. `generate` deletes them all in `finally`. Always create solids through `ctx.g` (or `g.track`); untracked WASM objects leak.

**Body** (`walls.ts`, `contours.ts`, `layers/quadWalls.ts`, `wallRelief.ts`): no interior walls, real through-openings, triangular gables under gable roofs, chamfered corners (`cornerRadius` 6 mm inside, `CHAMFER` outside), plinth, and a cornice profile (`triangular | stepped | none`). Where an upper storey's walls continue down inside the lower storey, those walls get openings with 4 mm posts and a lintel (the walls layer's `openings` param). `printPrep` unions walls, plinth and relief (`plain | brick | stone`) into one `Корпус` part. It also names the roofs and records pairwise `overlaps`.

**Roofs** (`roofGroups.ts` classification, `roofs.ts` providers `pitched`/`veranda`, `skeleton.ts` weighted straight skeleton, wrapped by `layers/quadRoofs.ts`). This is the most complex and fragile area. Current rules:
- A strip one cell wide gets a long gable roof; a strip two cells wide (any length) gets a bigger gable; a block of 3×3 or more becomes a veranda. A single strip may meet a double strip only at a right angle; a parallel one becomes a veranda.
- A lower roof touching an upper storey along a side becomes a shed one cell deep: half the pitch, no windows on the wall above. Anything deeper becomes a veranda. A one-cell ring around the upper storey gets one wrapping shed with hips at the corners. A cell that touches the upper storey only at a vertex is allowed only as such a ring corner.
- Parts joined only by a vertex bridge are classified separately. A ridge that butts into a wall stays a gable. Strip ends with clean corners stay gables; the other ends become hips.
- Anything that fits no rule becomes a veranda, and so does its whole connected region: a slope never runs down onto a deck. A veranda is a flat removable deck on the same seating lip, and a door is placed onto an upper-storey veranda. If the upper storey splits a roof, each piece is exported as its own part.
- Switches: without the `wings` rule, strips get hips instead of gables. With the roofGroups layer off, each region gets one hip roof (no gables, no verandas). `pitch` ranges from 20 to 45°. Roof relief options are `plain | tile | metal`.

**Rules** (`src/rules/`): `default.ts` declares the layers, their params (`range`, `assetSet`, `enum`, `bool`) and rules `{when: [conditions], apply: action}`. `conditions.ts` holds predicates, `actions.ts` re-exports placement functions from the layers, and `runner.ts` evaluates them. A `required` rule has no switch of its own; its layer's switch turns it off. To add a behavior, add a condition, an action and a rule entry. The UI is `RulesPanel.vue` / `RuleParameters.vue`.

**Inserts** (`layers/doors.ts`, `windows.ts`, `chimney.ts`, `skylights.ts`, `dormers.ts`, shared `inserts.ts`; catalog in `src/tiles/assets.ts` + `src/tiles/assets/`). Each insert makes a visible part, a peg, and a cutter that `storey.cuts` subtracts from the body or roof.
- **Density** (0–100 %, default `DEFAULT_DENSITY` 0.6) sets the share of free wall slots that get windows (doors count as taken). The same share applies to roof cells under slopes or gables that get roof inserts. At 0 % only the main door remains, and the main door is always placed.
- **Windows** go into random slots over all storeys and facades. Slots directly above or below a window, and slots on crowded facades, are less likely. The style palette grows with house size (1–2 cells → 1 style, 3–4 → 2, 5–6 → 3, more → 4), and each facade uses one style. If no palette style fits a slot, another kind is taken and joins the palette. Wide windows and wide doors need a straight wall run.
- **Roof inserts**: at most one per roof cell (`freeRoofCell`) and at most one chimney. Then gable windows (`skylight`, only if the roof covers ≥ `minCells`, default 4) and dormers, largest gables and slopes first; the second and later ones are numbered. The chimney and dormers must fit on one roof plane with at least `ROOF_EDGE_MARGIN` 2.5 mm from the ridge, hips, valleys, gables and eave. They are pushed up to 6 mm further from the plane's edges. The chimney picks the slope with the most room. A chimney placed by hand stays where the user put it.
- **Glazing** (off by default): without it, openings go through. With it, frames get a 0.4 mm stop and a pocket for a separate 1 mm `glass` part (with `seatGap`) that is inserted from inside.
- Barn doors go only on a ground-floor facade at least three cells long.

**App/UI**: `src/app.ts` handles the scene, picking, undo, views (`assembled | exploded | shell`), STL/ZIP export (`gen/export.ts`, `stl.ts`) and print-area layout. `placementPreview.ts` previews placements. `projectFile.ts` saves and loads projects (format `rooflet-map`, version 2, with legacy `house-builder-map` import support). `navigation.ts` handles the camera, Fusion-style: two-finger/drag pans, Shift rotates, pinch/wheel zooms to the cursor. Left click adds, right click removes. Vue components live in `src/App.vue` and `src/components/` (with `ui/` primitives), and state in `src/editorState.ts` (keep meshes shallow). Theme colors are in `@theme` in `src/style.css`. Icons are Scarlab, listed in the safelist in `vite.config.ts`.

## Roadmap (not implemented)

Asset editor with GLB/GLTF/STL import (pivot, cutter, pegs, gaps, style sets), tower roofs (conical/pyramid), better valleys and roof joints, more procedural decor, and stronger fit checks before export.
