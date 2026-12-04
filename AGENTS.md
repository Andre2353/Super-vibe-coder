# AGENTS.md — Super Vibe Coder: Fantasy Smash Arena

Permanent engineering rules for this repository (Native Web Architecture v2.1).

## 1. Architecture & Layer Separation
- **Native Web Stack ONLY:** HTML5, CSS3, TypeScript (`strict: true`, `noUnusedLocals: true`), Vite, Canvas 2D, PeerJS (Phase 5), Web Audio API, Sharp (dev-only asset pipeline). No React, JSX/TSX, Tailwind CSS, or frontend UI frameworks.
- **Layer A (HTML/CSS/TS UI):** Menus, fighter/arena selection, lobby, HUD, pause/victory screens, and dev tools live in `src/ui/` and `src/screens/` with modular CSS in `src/styles/`. Use explicit DOM manipulation (`querySelector`, `addEventListener`, `classList`, `dataset`), selective updates (never rebuild DOM via `innerHTML` every frame), and clean listener teardown on screen transitions.
- **Layer B (Canvas 2D Engine):** All combat physics, collisions, AI, hitboxes, hurtboxes, projectiles, particles, camera, and 60 Hz fixed-timestep simulation (`FIXED_DT = 1 / 60`, `MAX_FRAME_TIME = 0.25`) live exclusively in `src/engine/`, completely decoupled from the DOM. Push lightweight HUD snapshots at 15–20 Hz or on meaningful value changes.
- **Module size:** Target up to ~300 lines per cohesive module.
- **TypeScript strictness:** Keep `strict: true` and `noUnusedLocals: true`. Never hide type errors with `any` or unsafe casts.

## 2. Assets & Sprite Pipeline
- **Single source of truth:** `public/assets/roster-sheet.jpg` (17 rows × 6 columns; row 0 header, rows 1–16 fighters, col 0 name, cols 1–5 IDLE/RUN/JUMP/ATTACK/HURT).
- **No fabricated sprites:** Never generate fake placeholder sprites or replace the original roster sheet.
- **No blind grid slicing:** `scripts/extract-sprites.mjs` must detect grid dividers dynamically via projection profiles with validated fallback, remove exterior backgrounds via border Flood-Fill BFS (preserving interior whites), apply anti-fringing, and normalize using `sharp.kernel.nearest`.
- **Committed outputs:** Keep `public/assets/sprites/*.png`, `public/assets/portraits/*.png`, and `src/data/sprites-manifest.json` versioned in Git. Never run Sharp during Vercel production builds.
- **Keyframes, not sequential frames:** The 5 poses per spritesheet are distinct visual states, not a continuous animation strip.

## 3. Roster & Determinism
- `src/data/roster.ts` is the Single Source of Truth for the 16 fighters in canonical order.
- Keep simulation deterministic (seeded RNG, stable update/collision order, no `Math.random()` or wall-clock dependencies in combat logic).

## 4. Git, Security & Dependencies
- **Branch & Remote:** Main branch `main`, remote `origin` → `https://github.com/Andre2353/Super-vibe-coder.git`.
- **Never run `git push` or deploy** without explicit user authorization.
- **Never run destructive Git commands** (`git reset --hard`, `git clean -fd`).
- **Atomic commits:** Only commit after all phase validation gates pass, using Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`) and staging only phase-relevant files.
- **No secrets in frontend:** Never store credentials or private tokens in `VITE_` variables.
- **Dependencies:** Do not add or upgrade dependencies without technical justification and lockfile updates. On Windows PowerShell with restricted script execution, use `npm.cmd` and `npx.cmd`.

## 5. Phase Execution & Validation Gates
- Work strictly one phase at a time: **INSPECT → PLAN → IMPLEMENT → TEST → VALIDATE → DOCUMENT → STOP**.
- Required gates before committing any phase: `npx.cmd tsc --noEmit`, `npm.cmd run build`, `git diff --check`, automated tests (when present), and visual inspection (when browser is available).
- Never advance automatically to the next phase; wait for explicit user approval (`"pode seguir"`).
