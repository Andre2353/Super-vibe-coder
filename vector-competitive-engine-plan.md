# Super Vibe Coder — Competitive Vector HiDPI Engine Plan (4 Weeks)

## 1. Overview & Architectural Decisions
Full competitive refactoring of **Super Vibe Coder — Fantasy Smash Arena** from a 16-bit `640x360` pixel-art prototype into a 60 Hz deterministic competitive Platform Fighter with Brawlhalla-style HiDPI vector rigs, calibrated 4-arena geometry, and 1v1–3v3 PeerJS multiplayer deployed statically on Vercel.

- **Project Type:** `WEB` (Static SPA + Deterministic Canvas 2D Engine + PeerJS WebRTC)
- **Active Branch:** `feature/vector-competitive-engine`
- **Approved Socratic Gate Decisions:**
  - **1A (`AGENTS.md` v3.0 & Safe Visual Transition):** Keep PNG sprites solely as visual fallback in Phases 1–2; remove `640x360` buffer, `PixelArtAtlas.ts`, `extract-sprites.mjs`, PNG sprite sheets, and `sharp` in Phase 3.
  - **2A (Star Host-Authoritative P2P + Prediction & Lightweight Rollback):** Fixed `slotId` (`0..5`) ordering for 2–6 fighters (`1v1` to `3v3`), 16-bit input bitmasks per tick, ring-buffer state snapshots, and 32-bit FNV-1a `WorldState` checksums.
  - **3 (Ledge Trump + Hybrid Local/Global Hitstop):** Brawlhalla/Ultimate-style Ledge Trump (no passive edge-blocking; new grabber pops previous occupant off with decaying regrab i-frames) + Local Pair Hitstop (`2–6f` on attacker/defender only) + Global Hitstop (`8f` strictly on heavy/lethal KO blows).

---

## 2. Critical Engine Audit — Technical Debts, Risks & High-Leverage Upgrades

### 2.1 Identified Legacy Debts & Structural Risks
| # | Area | Legacy Risk / Debt Detected | Engineered Remediation |
| :- | :--- | :--- | :--- |
| **D1** | **Collision & Tunneling** | Legacy `sweptAABBIntersects` used a 16-step discrete loop; `PlatformSystem` lacked Ledge Snap, Ledge Trump, Wall-Slide, and Wall-Jump. | Continuous slab Time-of-Impact (`toi ∈ [0,1]`) solver in `SweptCollisionSolver.ts` + explicit arena `ledges` + `wallJumpable` solid faces. |
| **D2** | **Ledge Stalling & Edge Guard** | Unbounded ledge invulnerability allows infinite stalling; passive edge occupancy stalls off-stage play. | **Ledge Trump** displacement (`TRUMP_POP_VX/VY`) + decaying regrab invulnerability (`24f → 16f → 8f → 0f`) reset only upon landing on stage. |
| **D3** | **3v3 Global Hitstop Stutter** | `world.hitstopTicksRemaining` froze all 6 fighters globally on every light hit or projectile poke. | **Per-Fighter `combat.hitstopTicks` (2–6f)** freezes only attacker & target while buffering inputs; **Global `8f` freeze** triggers exclusively on heavy lethal blows (`launchSpeed >= 780`). |
| **D4** | **Locomotion Rigidity** | No Coyote Time when stepping off edges, no Dash-Dance pivot window, and Samurai lacked frame/momentum differentiation. | Added `COYOTE_TIME_TICKS = 4`, `INITIAL_DASH_TICKS = 9` instant pivot, 8-way normalized Air Dodge, and Samurai `attackImpulseX` + early on-hit/post-dodge cancel windows. |
| **D5** | **1v1-Locked Netcode & Silent Desync** | `SnapshotSerializer.ts` hardcoded `[NetPlayerSnapshot, NetPlayerSnapshot]` (2 players) with no state hash verification. | Upgraded to dynamic `2..6` player slots sorted by `slotId` + deterministic 32-bit FNV-1a `computeWorldStateHash(world)` for replay/rollback desync detection. |
| **D6** | **HiDPI Fill-Rate & Bundle Weight** | Unclamped `devicePixelRatio` (3x–4x on 4K/Retina) causes 8M+ px fill-rate drops; eager PeerJS import adds ~85 KB to offline routes; `sharp` slows CI installs. | Clamp `dpr = Math.min(window.devicePixelRatio, 2.0)`, cache static arena vector layers in offscreen `Path2D`/canvas, lazy-load `/online` route, and purge `sharp` in Phase 3. |
| **D7** | **Host Drop & Listener Leaks** | P2P Star topology ends room if Host drops; keyboard/WebRTC listeners risk leaking across SPA route transitions. | Explicit `destroy()` lifecycle contracts, `window` blur reset, PeerJS heartbeat timeout banner, and deterministic last-snapshot match summary on Host drop. |

### 2.2 Recommended Technical Upgrades Adopted
1. **Deterministic Replay Checksum Gate:** Every simulation test hashes quantized positions, velocities, flags, timers, projectiles, and `SeededRng` state via FNV-1a (`computeWorldStateHash`) so even a 1-tick drift fails CI immediately.
2. **Dynamic Route Code-Splitting (`/online`):** Lazy-load `PeerJS` screen module via dynamic `import()` so `/` and `/game-test` boot with minimal JS payload on Vercel Edge CDN.
3. **Hybrid Adaptive Input Delay (1–2f) + Rollback (up to 6f) for Phase 4:** Prevents visual teleportation on 3v3 chaotic scrambles over WAN while keeping local responsiveness crisp.
4. **Path2D & Static Layer Caching for Phase 3 Vector Renderer:** Pre-build `Path2D` primitives per rig bone and cache static vector parallax layers per viewport resize to sustain 60 FPS with 6 fighters + VFX.

---

## 3. 4-Week Incremental Execution Breakdown

### Phase 1 (Week 1 — Current Execution): Deterministic Physics Core & 4 Calibrated Arenas
- [x] **T1.1 (`@project-planner` / `@architecture`):** Update `AGENTS.md` (v3.0), harden `vercel.json` (SPA rewrites + immutable JS/CSS cache + security headers), and author `vector-competitive-engine-plan.md`.
  - *Verify:* Files present in root; `vercel.json` valid JSON.
- [x] **T1.2 (`@game-developer` / `@clean-code`):** Create `src/engine/config/PhysicsConfig.ts` and `src/engine/config/CombatConfig.ts` eliminating magic numbers across physics, ledge, wall, hitstop, and Samurai indirect balance parameters.
  - *Verify:* `npx tsc --noEmit` passes with zero unused locals.
- [x] **T1.3 (`@game-developer`):** Implement `src/engine/core/FixedTimestepLoop.ts` (60 Hz accumulator + `alpha` interpolation + spiral clamp telemetry) and `src/engine/core/SeededRng.ts` (+ FNV-1a `computeWorldStateHash`).
  - *Verify:* Unit tests confirm 60 Hz step invariance at 60/120/144 Hz frame deltas and bit-identical RNG/state hashes.
- [x] **T1.4 (`@game-developer`):** Redesign and isolate the 4 competitive arenas in `src/data/arenas/` (`ArenaSchema.ts`, `bastilhaFlutuante.ts`, `ponteDoAbismo.ts`, `santuarioDasRuinas.ts`, `forjaVulcanica.ts`, `index.ts`) with proportional single-jump platform heights (`Δy = 135–145u`), `wallJumpable` solid walls, explicit `ledges`, calibrated Blast Zones, and 6-player 3v3 spawns/respawns.
  - *Verify:* All 4 arenas validate schema bounds, platform heights `< singleJumpApex`, and non-overlapping 6-slot spawns.
- [x] **T1.5 (`@game-developer`):** Implement `src/engine/physics/SweptCollisionSolver.ts` (continuous TOI Swept AABB, Solid/Wall-Slide, Semisolid one-way + drop-through, Magnetic Ledge Snap + Ledge Trump + decaying regrab i-frames) and `src/engine/physics/LocomotionSystem.ts` (Coyote Time, Dash-Dance pivot, Wall-Jump, Ledge Jump/Climb/Drop, 8-way Air-Dodge, Fast-Fall, Samurai `attackImpulseX` & early cancel hooks), integrated with Local Pair / Global Hitstop and `2..6` slot `SnapshotSerializer` + lazy `/online` chunking.
  - *Verify:* `npx tsc --noEmit`, `npx vitest run` (50/50 tests across 11 suites), and `npm run build` all pass 100%.

### Phase 2 (Week 2): Competitive Combat Formula, Full 16-Fighter Frame Data & Tactical AI
- [x] **T2.1:** Upgrade `KnockbackSystem.ts` to non-linear BKB/KBG weight-scaled formula + perpendicular DI rotation + hitstun hit-cancel windows.
- [x] **T2.2:** Author per-fighter frame data tables in `src/data/fighters/frameData.ts` for all 16 classes (highlighting Samurai's 3f startup / 5f recovery / Iai dash-cancel / directional micro-momentum and Elfo's buffed aerial/zoner kit).
- [x] **T2.3:** Upgrade `CpuController.ts` for Ledge Climb/Jump/Trump awareness, Wall-Jump recovery, and platform drop-through pursuit.

### Phase 3 (Week 3 — Updated to 4x4 Pixel-Art Reference SSOT): Standardized 128x128 Atlas, Visual Models & Alignment
- [x] **T3.1:** Adopt official 4x4 reference sheet (`public/assets/roster-4x4-ref.jpg`), rewrite `scripts/extract-sprites.mjs` for dark-slate BFS flood-fill extraction into `128x128` standardized frames (`640x128` sheets, `96x96` portraits, `512x512` `roster-4x4-atlas.png`, manifest v2.0.0), and cleanly replace `demonio` → `golem` and `bruxo` → `ladino`.
- [x] **T3.2:** Author `src/data/fighters/visualModels.ts` declaring explicit `feetAnchor`, `weaponPivot`, `hurtboxRatio`, `hitboxSockets`, and 4-tone `palette` for all 16 canonical fighters, keeping Samurai's competitive frame data (`3/3/5`, `2f` landing lag) and Elfo's buff intact.
- [x] **T3.3:** Align `SpriteRenderer.ts` to `visualModels.ts` `feetAnchor`, clamp `devicePixelRatio <= 2.0` in `CanvasRenderer.ts` & `Camera.ts`, keep `sharp` strictly offline (zero runtime/build dependency on Vercel), and update `AGENTS.md` + alignment test suite.
- [x] **T3.4:** Full 18-state `PlayerAction` animation & reaction machine (`dash_start`, `dash_pivot`, `jump_up`, `fall`, `fast_fall`, `wall_slide`, `ledge_hang`, `dodge`, `air_dodge`, `hitstun`, `tumble`, `landing_lag`, `special_windup`, `respawn`), afterimages/telegraph/smear VFX, and localized hitstop shake.
- [x] **T3.5:** Implement deterministic 16-fighter `PassiveSystem.ts` (zero `Math.random()`, fixed `slotId` order) + strict **Samurai Speed Supremacy** cap (`groundSpeed: 455`, `airSpeed: 390`, `3/3/5` light, `2f` landing lag) + real anti-spam special cooldowns (`150–270f`) with `>= 8f` telegraph windup and PeerJS `SnapshotSerializer` sync.

### Phase 4 (Week 4): PeerJS 1v1–3v3 Star P2P Rollback & Final Vercel Audit
- [x] **T4.1:** Implement `src/engine/net/RollbackManager.ts` (up to 6 ticks rollback + adaptive input-delay clamp: `1–2f` in 1v1, `1–3f` in 3v3) over PeerJS DataChannels with full passive/drop-through/hitstop/afterimage/RNG parity in `SnapshotSerializer.ts` and `SeededRng.ts`, supporting `1v1`, `2v2`, and `3v3` presets.
- [x] **T4.2:** Add `/online` network resilience (`HOST_TIMEOUT_MS = 6000` heartbeat watchdog, clean `leaveRoom`/`destroy` & `window` listener teardown), verify deterministic rollback reconciliation without duplicated hitstop/afterimages/drop-through/events, and pass all Phase X verification gates.

---

## 4. Phase X: Verification Gates
- [x] TypeScript strict check: `npx.cmd tsc --noEmit` (0 errors)
- [x] Unit + Determinism + Stress test suite: `npx.cmd vitest run` (100% pass)
- [x] Vercel static production build & code-splitting check: `npm.cmd run build`
- [x] Whitespace / diff hygiene: `git diff --check`
