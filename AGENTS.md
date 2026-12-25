# AGENTS.md — Super Vibe Coder: Fantasy Smash Arena

Permanent engineering rules for this repository (**Competitive Vector HiDPI Architecture v3.0**).

## 1. Architecture & Layer Separation
- **Native Web Stack ONLY:** HTML5, CSS3, TypeScript (`strict: true`, `noUnusedLocals: true`, `noUncheckedIndexedAccess: true`), Vite, Canvas 2D HiDPI, PeerJS (WebRTC P2P), Web Audio API. No React, JSX/TSX, Tailwind CSS, or persistent Node game servers.
- **Vercel Static/Edge Compatibility:** Production builds (`npm run build`) must be 100% static, fast, and free of native server runtime dependencies. Code-split `/online` (PeerJS) where appropriate to keep initial bundle startup minimal.
- **Layer A (HTML/CSS/TS UI):** Menus, fighter/arena selection, lobby (`/online`), HUD, pause/victory overlays, and dev tools live in `src/ui/` and `src/screens/` with modular CSS in `src/styles/`. Use explicit DOM manipulation (`querySelector`, `addEventListener`, `classList`, `dataset`), selective updates (never rebuild DOM via `innerHTML` every frame), and deterministic listener teardown on screen transitions.
- **Layer B (Canvas 2D Competitive Engine):** All fixed-timestep simulation (`FIXED_DT = 1 / 60`), swept collisions, locomotion, ledge/wall mechanics, knockback, DI, hitstop, AI, projectiles, state hashing, and HiDPI rendering live exclusively in `src/engine/`, completely decoupled from the DOM. Push lightweight HUD snapshots at ~15 Hz or on meaningful state changes.
- **Zero Magic Numbers:** All physics, collision, ledge, locomotion, frame data, knockback, and arena constants must reside in typed configuration modules (`src/engine/config/`, `src/data/`).
- **Module Size & Clean Code:** Target cohesive modules up to ~300 lines. Never mask type errors with `any` or unsafe casts.

## 2. Visual Pipeline & Migration Policy (Decision 1A)
- **Target Visual Language (v3.0 Vector HiDPI):** Brawlhalla-inspired 2D hierarchical vector rigs (head, torso, limbs, weapon) rendered on a HiDPI Canvas (`Math.min(window.devicePixelRatio, 2)`), featuring bold dark outlines, 2–3 tone cel-shading, high foreground/background contrast, multi-layer vector parallax arenas, and cartoon smear-frame VFX.
- **Safe Migration Window (Phases 1–2 → Phase 3):**
  - **Phases 1 & 2:** Existing PNG sprites/portraits remain temporarily as a visual fallback to validate physics, frame data, and 1v1–3v3 gameplay on screen without interruption.
  - **Phase 3 Cutover:** Completely remove the `640x360` offscreen pixel buffer, `imageSmoothingEnabled = false`, `PixelArtAtlas.ts`, `scripts/extract-sprites.mjs`, `sharp`, and pixel-art sprite sheets once the 16 vector rigs and rig-synchronized hitboxes/hurtboxes are active.

## 3. Roster, Competitive Balance & Determinism
- **16 Canonical Fighters:** `src/data/roster.ts` defines the 16 fighters (including the buffed Elfo and indirect frame-data/fluency priority on Samurai: lowest light/aerial startup & recovery, early on-hit/post-dodge dash-cancel windows, and coupled forward `attackImpulseX` micro-momentum rather than highest raw paper run speed).
- **Strict 60 Hz Determinism:**
  - Simulation advances strictly in `FIXED_DT = 1 / 60` steps with visual `alpha` interpolation restricted to the rendering layer (`120Hz/144Hz` smooth output).
  - Never call `Math.random()`, `Date.now()`, or `performance.now()` inside combat/physics logic; use `SeededRng` exclusively.
  - Iterate fighters strictly in fixed `slotId` (`0..5`) order and verify determinism via 32-bit FNV-1a `WorldState` replay hashes.
- **Multiplayer Topology (Decision 2A):** Star Host-Authoritative P2P over PeerJS (`/online`) supporting `1v1` to `3v3` (2–6 slots) with compact per-tick input bitmasks, local input prediction, lightweight input rollback, and integer-counter Hitstop (2–6f local pair freeze; 8f global freeze reserved for lethal heavy KO blows).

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
