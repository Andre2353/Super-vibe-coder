# AGENTS.md — Super Vibe Coder: Fantasy Smash Arena

Permanent engineering rules for this repository (**Competitive Pixel-Art Atlas & Physics Engine v3.1**).

## 1. Architecture & Layer Separation
- **Native Web Stack ONLY:** HTML5, CSS3, TypeScript (`strict: true`, `noUnusedLocals: true`, `noUncheckedIndexedAccess: true`), Vite, Canvas 2D (nearest-neighbor pixel-crisp rendering with clamped `devicePixelRatio <= 2.0`), PeerJS (WebRTC P2P), Web Audio API. No React, JSX/TSX, Tailwind CSS, or persistent Node game servers.
- **Vercel Static/Edge Compatibility:** Production builds (`npm run build`) must be 100% static, fast, and free of native server runtime dependencies. `sharp` is strictly an offline dev-time asset tool (`npm run extract:sprites`), never imported by `src/` or executed during Vercel builds. Code-split `/online` (PeerJS) to keep initial bundle startup minimal.
- **Layer A (HTML/CSS/TS UI):** Menus, fighter/arena selection, lobby (`/online`), HUD, pause/victory overlays, and dev tools live in `src/ui/` and `src/screens/` with modular CSS in `src/styles/`. Use explicit DOM manipulation (`querySelector`, `addEventListener`, `classList`, `dataset`), selective updates (never rebuild DOM via `innerHTML` every frame), and deterministic listener teardown on screen transitions.
- **Layer B (Canvas 2D Competitive Engine):** All fixed-timestep simulation (`FIXED_DT = 1 / 60`), swept collisions, locomotion, ledge/wall mechanics, knockback, DI, hitstop, AI, projectiles, state hashing, and rendering live exclusively in `src/engine/`, completely decoupled from the DOM. Push lightweight HUD snapshots at ~15 Hz or on meaningful state changes.
- **Zero Magic Numbers:** All physics, collision, ledge, locomotion, frame data, knockback, and arena constants must reside in typed configuration modules (`src/engine/config/`, `src/data/`).
- **Module Size & Clean Code:** Target cohesive modules up to ~300 lines. Never mask type errors with `any` or unsafe casts.

## 2. Official Visual Pipeline — Multi-Pose 6x4 Pixel-Art Sheets & 4x4 Reference SSOT
- **Source of Truth:**
  - Offline real multi-pose 6×4 pixel-art source sheets: `assets-src/sheets/<id>-6x4-ref.jpg` (outside `public/`, never shipped to Vercel).
  - Canonical 4×4 fallback roster reference: `public/assets/roster-4x4-ref.jpg`.
  - Processed offline via `scripts/extract-sprites.mjs` (`sharp`) into:
  - Standardized **`128x128`** frames with crisp dark `#120e1a` outlines and cel-shading.
  - Per-fighter horizontal spritesheets: `public/assets/sprites/<id>.png` (`2432x128`: 19 dedicated reaction frames matching `PlayerAction` 1:1).
  - Portraits: `public/assets/portraits/<id>.png` (`96x96`).
  - Packed reference atlas: `public/assets/roster-4x4-atlas.png` (`512x512`).
  - Manifest v3.1.0: `src/data/sprites-manifest.json` (`multiPoseSheet` + `uniquePoseCount`).
- **Canonical 4x4 Row-Major Roster Order:**
  - **Row 1:** `samurai` | `elfo` | `elfo_negro` | `assassino`
  - **Row 2:** `monge` | `barbaro` | `ogro` | `cavalheiro`
  - **Row 3:** `paladino` | `necromante` | `mago` | `cronomante`
  - **Row 4:** `ladino` | `valkyrie` | `druida` | `golem`
- **Alignment SSOT (`src/data/fighters/visualModels.ts`):** Every fighter explicitly declares `gridCell`, `frameSize` (`128`), `feetAnchor` (`{ x: 0.5, y: 0.9688 }`), `weaponPivot`, `hurtboxRatio`, `hitboxSockets`, and 4-tone `palette` to guarantee zero visual/collision drift.
- **Rendering Performance:** Keep `PixelArtAtlas.ts` caching tilesets/Bayer patterns once at boot, `SpriteRenderer.ts` decoding sprites asynchronously once per fighter, and `CanvasRenderer.ts` clamping display `devicePixelRatio` to `MAX_RENDER_DPR = 2`.

## 3. Roster, Competitive Balance & Determinism
- **16 Canonical Fighters:** `src/data/roster.ts` matches the exact 4x4 grid order (`golem` and `ladino` replace legacy `demonio` and `bruxo`). Preserve **Elfo**'s buffed zoner/aerial profile and **Samurai**'s indirect competitive priority (`3/3/5` `ground_light`, `2f` `air_light` landing lag, early on-hit/post-dodge dash-cancel, coupled forward `attackImpulseX` micro-momentum, without highest raw paper run speed).
- **Strict 60 Hz Determinism:**
  - Simulation advances strictly in `FIXED_DT = 1 / 60` steps with visual `alpha` interpolation restricted to the rendering layer (`120Hz/144Hz` smooth output).
  - Never call `Math.random()`, `Date.now()`, or `performance.now()` inside combat/physics logic; use `SeededRng` exclusively.
  - Iterate fighters strictly in fixed `slotId` (`0..5`) order and verify determinism via 32-bit FNV-1a `WorldState` replay hashes.
- **Multiplayer Topology (Decision 2A):** Star Host-Authoritative P2P over PeerJS (`/online`) supporting `1v1` to `3v3` (2–6 slots) with compact per-tick input bitmasks, local input prediction, lightweight input rollback, Ledge Trump, and integer-counter Hitstop (2–6f local pair freeze; 8f global freeze reserved for lethal heavy KO blows).

## 4. Git, Security & Dependencies
- **Branch Workflow:** Develop major refactors on dedicated feature branches (`feature/<task-slug>`, e.g., `feature/vector-competitive-engine`) before merging to `main` (`origin` → `https://github.com/Andre2353/Super-vibe-coder.git`).
- **Never run `git push` or deploy** without explicit user authorization.
- **Never run destructive Git commands** (`git reset --hard`, `git clean -fd`).
- **No secrets in frontend:** Never store private tokens or credentials in `VITE_` variables.
- **Windows PowerShell:** Use `npm.cmd` and `npx.cmd` when script execution policy is restricted.

## 5. Phase Execution & Validation Gates
- Work one phase at a time: **INSPECT → PLAN → IMPLEMENT → TEST → VALIDATE → DOCUMENT → STOP**.
- Required validation gates before completing any phase:
  1. `npx.cmd tsc --noEmit`
  2. `npx.cmd vitest run`
  3. `npm.cmd run build`
  4. `git diff --check`
- Never advance automatically to the next phase without explicit user approval.
