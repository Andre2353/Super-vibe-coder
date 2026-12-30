# Super Vibe Coder — Fantasy Smash Arena

Jogo de luta em plataforma competitivo estilo *Smash Bros.* com **Pixel Art Atlas Multi-Pose (19 quadros dedicados por lutador)**, física determinística a **60 Hz** (`Swept AABB`, *Ledge Trump*, *Hitstop* local/global), **Team Battles (1v1, 2v2 e 3v3 — até 6 lutadores simultâneos)**, **6 Arenas (com Modo Dinâmico Hostil ON/OFF e Aleatório)**, **IA de CPU tática** e **Multiplayer P2P / LAN via WebRTC (PeerJS)** com *rollback* leve — 100% estático e pronto para deploy na **Vercel**.

---

## Principais Recursos (Engine v3.1)

- **19 Sprites Dedicados por Lutador (`2432×128`, manifest `v3.1.0`):**
  - Pipeline híbrido offline em `scripts/extract-sprites.mjs` (`sharp`, nunca incluído no bundle da Vercel): **16/16 lutadores** extraídos de pranchas reais **6×4** em `assets-src/sheets/` (`idle`, `run`, `dash_start`, `dash_pivot`, `jump_up`, `fall`, `fast_fall`, `wall_slide`, `ledge_hang`, `dodge`, `air_dodge`, `hitstun`, `tumble`, `landing_lag`, `attack`, `special_windup`, `special_active`, `ko`, `respawn`), com contorno `#120e1a` e alinhamento SSOT em `src/data/fighters/visualModels.ts` (`feetAnchor`, `weaponPivot`, `hurtboxRatio`, `hitboxSockets`).
- **Elenco Canônico 4×4 (16 Lutadores com Passivas Criativas & Cooldown Anti-Spam):**
  - **Linha 1:** **Samurai** (`Fluxo Iai` — *glass cannon* / vilão final: supremacia absoluta de velocidade/frame data `3/3/5` + `2f` landing lag + *dash-cancel*, peso leve `0.82` e IA `hard` evasiva em dano alto) | **Elfo** (`Vento Cortante`, buffado) | **Elfo Negro** (`Marca do Crepúsculo`) | **Assassino** (`Passo Fantasma`)
  - **Linha 2:** **Monge** (`Redireção de Chi`) | **Bárbaro** (`Fúria Incontrolável`) | **Ogro** (`Inércia Colossal`) | **Cavalheiro** (`Contra-Guarda Real`)
  - **Linha 3:** **Paladino** (`Égide Radiante`) | **Necromante** (`Colheita de Almas`) | **Mago** (`Ressonância de Orbe`) | **Cronomante** (`Eco Temporal` + `Fenda Temporal` — substitui o legado Arqueiro)
  - **Linha 4:** **Ladino** (`Emboscada de Abertura` — substitui Bruxo) | **Valkyrie** (`Vórtice Alado`) | **Druida** (`Raízes de Ancoragem`) | **Golem** (`Sobrecarga Sísmica` — substitui Demônio)
- **6 Arenas Únicas + Cache Offscreen (`ArenaLayerCache`) + Leitura Competitiva:**
  - Toggle **Arenas Dinâmicas (ON / OFF)** no menu local e no lobby online, além do **Modo Aleatório (`random`)** determinístico via `SeededRng` (`resolvedArenaId` sincronizado via `lobby_sync`).
  - **OFF:** modo competitivo puro (zero hazards, zero power-ups, zero minions).
  - **ON (hazards hostis sem auto-compensação):**

| Arena | Hazard Dinâmico (ON) | Power-Up Exclusivo |
| --- | --- | --- |
| **Bastilha Flutuante** | *Colapso & Contrapeso* (queda cíclica das semi-sólidas laterais + inclinação real do deck) | **Estandarte de Vento** |
| **Ponte do Abismo** | *Cortejo da Morte* (após `600t` sem KO, mini cavaleirinhos neutros `teamId: null` com *telegraph* curto, ataque rápido anti-stall e saída limpa após impacto/tempo) | **Âncora do Vazio** (`-22%` KB horizontal) |
| **Santuário das Ruínas** | *Pulso & Polaridade* (alternância semi-sólida ↔ sólida + inversão de polaridade de *knockback*) | **Relíquia Solar** (`-10%` cura + `+10%` KB) |
| **Forja Vulcânica** | *Escalada de Lava* (mantém sempre `≥ 3` plataformas ativas acima do magma; *blast zone* inferior móvel, *respawn* seguro e **Golem** imune ao dano térmico) | **Núcleo de Escória** (`+14%` dano) |
| **Catedral do Eclipse** | *Janela de Contrapeso* (varredura cíclica do sino/pêndulo interrompendo *recovery*) | **Prisma do Criador** (reflexão + `-30t` CD) |
| **Relicário das Marés** | *Corrente Invertida* (correntes opostas em duas faixas afetando corpos aéreos e projéteis) | **Pérola de Maré** (imunidade + pulo extra) |

- **Física Competitiva & Combate Determinístico (60 Hz):**
  - `FixedTimestepLoop` (60 Hz + interpolação `alpha` para monitores 120/144 Hz), colisão contínua **Swept AABB TOI**, *wall-slide*, *wall-jump*, *coyote time*, *dash-dance*, *air-dodge* direcional, **Ledge Snap / Ledge Trump** com invulnerabilidade decrescente.
  - Knockback não-linear (`Dano %`, `Peso`, `BKB`, `KBG`, `DI`), **Hitstop Híbrido** (`2–6f` local por par; `8f` global exclusivo para KOs pesados) e verificação de determinismo por hash **FNV-1a 32-bit** (`computeWorldStateHash`).
- **Multiplayer P2P / LAN (`/online` — Star Host-Authoritative):**
  - Chunk separado com *code-splitting* (`peerjs`), suporte `1v1` / `2v2` / `3v3` (2–6 slots), `RollbackManager` (reconciliação leve até `6f` sem duplicar hitstop/eventos), *input delay* adaptativo (`1–2f` em 1v1; `1–3f` em 3v3), watchdog de timeout do Host (`6s`) e limpeza determinística de listeners.
- **Skins / Variantes Visuais & Juice (Lote A):** paletas/auras alternativas para os 16 lutadores (`src/data/fighters/skins.ts`) garantindo contraste em *mirror matches* 3v3 + variante visual **Samurai Vilão Final (`Eclipse Carmesim`)** na CPU `hard`, SFX procedurais de `ledge_trump`, `hazard_warning` e `powerup_pickup` com *volume ducking* em KOs pesados, e *zoom* dramático em *last-stock* no `Camera.ts`.
- **Training Lab & Replays Compactos (Lote B):** painel retrátil em `/game-test` com toggle de *hitboxes/hurtboxes*, leitura ao vivo de *frame data* / `%` / *hitstun* / *landing lag* / `DI`, dummy configurável (`stand`, `recover`, `ledge_tech`, `evade`) com preset de `%` e reset instantâneo, além de gravação/reprodução/exportação JSON compacta de partidas 1v1–3v3 (`src/engine/replay/ReplaySystem.ts`) verificada por hash **FNV-1a**.
- **Áudio Procedural (Web Audio API):** efeitos sonoros sintetizados em tempo real, zero MP3/WAV externos.

---

## Arquitetura (Native Web Architecture v3.1)

Construído **100% em Web Nativa** — HTML5, CSS3 modular, TypeScript estrito (`strict`, `noUnusedLocals`, `noUncheckedIndexedAccess`), Vite, Canvas 2D (`devicePixelRatio <= 2.0`), PeerJS, Web Audio API e Vitest (**sem React, JSX ou Tailwind**).

```text
assets-src/sheets/          # Pranchas brutas 6x4 (offline, NUNCA enviadas para a Vercel)
src/
├── main.ts                 # Roteador SPA History API (/, /game-test, /online [lazy], /sprite-check)
├── data/
│   ├── arenas/             # 6 arenas isoladas + ArenaSchema.ts + resolveArenaSelection()
│   ├── fighters/           # frameData.ts (16 perfis) + visualModels.ts (âncoras/sockets SSOT)
│   ├── roster.ts           # Single Source of Truth dos 16 lutadores (ordem 4x4)
│   └── sprites-manifest.json
├── engine/                 # Camada B — Engine Canvas 2D determinística (desacoplada do DOM)
│   ├── arena/              # DynamicArenaSystem.ts (hazards hostis, minions neutros, power-ups)
│   ├── config/             # PhysicsConfig.ts e CombatConfig.ts (zero magic numbers)
│   ├── core/               # FixedTimestepLoop, GameLoop, World, GameState, TeamConfig, SeededRng
│   ├── physics/            # SweptCollisionSolver, LocomotionSystem, PhysicsSystem, KnockbackSystem
│   ├── combat/             # CombatSystem, SpecialSystem, ProjectileSystem, PassiveSystem, StockSystem
│   ├── ai/                 # CpuController (multi-alvo, Ledge Trump, Wall-Jump)
│   ├── net/                # PeerTransport, NetSession, RollbackManager, SnapshotSerializer
│   ├── rendering/          # CanvasRenderer, ArenaLayerCache, ArenaBackdropRenderer, SpriteRenderer, Camera
│   ├── effects/            # ParticleSystem, ScreenShake, AnimationController
│   ├── audio/              # AudioEngine (Web Audio API procedural)
│   ├── input/              # InputManager (bitmask 8-bit)
│   ├── replay/             # ReplaySystem (gravação/playback compacto 1v1–3v3 + hash FNV-1a)
│   ├── training/           # TrainingLabController (dummy modes, readout frame-data/DI, reset)
│   └── __tests__/          # 21 suítes Vitest (94 testes automatizados)
├── screens/                # Camada A — home-shell, game-test, online, sprite-check
├── ui/                     # GameHUD (adaptativo 2/4/6 cards + status dinâmico) e GameControls
└── styles/                 # CSS modular
scripts/
└── extract-sprites.mjs     # Pipeline dev-only (sharp) para fatiar 6x4 / 4x4 -> 2432x128
```

---

## Rotas da Aplicação

| Rota | Descrição |
| --- | --- |
| `/` | Tela inicial com visão geral e atalhos. |
| `/game-test` | Combate local **1v1 / 2v2 / 3v3**, times, Fogo Amigo, **Arenas Dinâmicas ON/OFF**, **Aleatório**, 16 lutadores e 6 arenas. |
| `/online` | Lobby e duelo **Multiplayer P2P / LAN** (lazy-loaded) com rollback leve, delay adaptativo e timeout watchdog. |
| `/sprite-check` | Ferramenta dev para inspeção visual dos 16 spritesheets (`304` poses). |

---

## Controles

| Ação | Jogador 1 (P1) | Jogador 2 (P2) |
| --- | --- | --- |
| Mover | `A` / `D` | `←` / `→` |
| Pular / Pulo Aéreo | `W` | `↑` |
| Descer Plataforma Semissólida / *Fast-Fall* | `S` | `↓` |
| Ataque Rápido | `F` | `J` |
| Ataque Forte (*Smash*) | `G` | `K` |
| Especial (segure Cima/Baixo para *Aim Tilt* ±22°) | `H` | `L` |
| Esquiva / *Air-Dodge* direcional | `Shift` | `Enter` ou `;` |
| Debug de Hitbox / Hurtbox / Ledges | `F3` | `F3` |

> No modo `/online`, cada jogador pode usar tanto o layout do P1 (`WASD + F/G/H + Shift`) quanto o layout do P2 (`Setas + J/K/L + Enter`).

---

## Como Rodar Localmente

Requisitos: **Node.js 20+** e npm.

```bash
npm install
npm run dev
```

### Scripts & Gates de Validação

| Comando | Ação |
| --- | --- |
| `npm run dev` | Inicia o Vite dev server com HMR. |
| `npx tsc --noEmit` | Verificação estrita de tipos (TypeScript). |
| `npx vitest run` | Executa as **21 suítes (94 testes)** unitárias, de determinismo, arenas, Training Lab, replays e stress 3v3. |
| `npm run build` | Valida tipos e gera o build estático em `dist/` (chunk `/online` separado). |
| `npm run preview` | Pré-visualiza o build de produção localmente. |
| `npm run extract:sprites` | Re-extrai sprites `2432×128`, retratos `96×96` e atlas `512×512` (dev-only). |

> No Windows PowerShell com política de execução restrita, use `npm.cmd` e `npx.cmd`.

---

## Deploy na Vercel

O projeto é 100% estático com `vercel.json` (rewrites SPA, cache imutável e headers de segurança). `sharp` e `assets-src/sheets/` não entram no bundle nem no deploy.
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
