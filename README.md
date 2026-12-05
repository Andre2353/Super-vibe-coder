# Super Vibe Coder — Fantasy Smash Arena

Jogo de luta em plataforma estilo *Smash Bros.* com estética **Dark Fantasy Pixel Art 16-bit**, simulação determinística a **60 Hz**, suporte a **Team Battles (1v1, 2v2 e 3v3 — até 6 lutadores simultâneos)**, **IA de CPU multi-alvo** e **Multiplayer Online / Rede Local (LAN) via WebRTC (PeerJS)** pronto para deploy estático na Vercel.

---

## Principais Recursos

- **Pixel Art 16-bit Autêntico (`640×360` → `1280×720`):** buffer interno pixel-perfect com blit inteiro 2× (`imageSmoothingEnabled = false`), tilesets `16×16` pré-gerados, céus com **Bayer 4×4 dithering**, contorno escuro 1px nos sprites e ponteiros triangulares pixel art.
- **4 Arenas Dark Fantasy Jogáveis:**
  1. **Bastilha Flutuante** — Layout *Battlefield* (1 ilha sólida + 3 plataformas semissólidas).
  2. **Ponte do Abismo** — Duelo plano limpo (*Final Destination*).
  3. **Santuário das Ruínas** — Base central média + 2 plataformas laterais elevadas.
  4. **Forja Vulcânica** — Plataforma larga + 2 baixas simétricas + 1 alta central sobre rio de lava.
- **16 Lutadores com Especiais Únicos (`src/data/roster.ts`):** Elfo, Mago, Demônio, Bárbaro, Arqueiro, Cavalheiro, Samurai, Bruxo, Druida, Ogro, Elfo Negro, Paladino, Monge, Assassino, Necromante e Valkyrie.
- **Sistema Avançado de Combate & Projéteis:**
  - Mira direcional (*Aim Tilt* ±22° segurando `Cima`/`Baixo`).
  - Arquétipos distintos: linear, leque, balístico com gravidade, teleguiado suave (`turnRate`) e zonas persistentes.
  - Colisão anti-tunneling (*Liang-Barsky swept segment vs AABB*), *Melee Clash* e **Reflexão de Escudo** do Cavalheiro (1.25× velocidade).
- **Team Battles (1v1, 2v2, 3v3 & Assimetria):** até 6 lutadores simultâneos (Time Azul vs Time Vermelho), opção de **Fogo Amigo (ON/OFF)**, vitória por eliminação completa do time adversário, estatísticas de **MVP** e **IA de CPU** (Fácil, Médio, Difícil) com *Edge Recovery* obrigatória.
- **Multiplayer P2P / LAN (`/online`):** protocolo Host-Authoritative via `peerjs` com código curto (`SVC-XXXX`), link direto (`?room=SVC-XXXX`), detecção de rota LAN/P2P e indicador de Ping (ms).
- **Áudio Procedural (Web Audio API):** 23 efeitos sonoros sintetizados em tempo real, sem arquivos MP3/WAV externos.

---

## Arquitetura (Native Web Architecture v2.1)

Construído **100% em Web Nativa** — HTML5, CSS3 modular, TypeScript estrito (`strict`, `noUnusedLocals`, `noUncheckedIndexedAccess`), Vite, Canvas 2D, PeerJS, Web Audio API e Vitest (**sem React, JSX ou Tailwind**).

```text
src/
├── main.ts                 # Roteador SPA History API (/, /game-test, /online, /sprite-check)
├── data/
│   ├── arenas.ts           # 4 arenas com geometria, paletas e 6 spawns/respawns por time
│   ├── roster.ts           # Single Source of Truth dos 16 lutadores e especiais
│   └── sprites-manifest.json
├── engine/                 # Camada B — Engine Canvas 2D determinística (desacoplada do DOM)
│   ├── core/               # GameLoop (60Hz), World, GameState, TeamConfig, SeededRng, Engines
│   ├── physics/            # PhysicsSystem, PlatformSystem, CollisionSystem, KnockbackSystem
│   ├── combat/             # CombatSystem, SpecialSystem, ProjectileSystem, StockSystem, Hitbox/Hurtbox
│   ├── ai/                 # CpuController (multi-alvo, até 5 CPUs simultâneas)
│   ├── net/                # PeerTransport, NetSession, SnapshotSerializer (WebRTC P2P/LAN)
│   ├── rendering/          # CanvasRenderer (640x360), PixelArtAtlas, ArenaBackdropRenderer, Sprite/Projectile/DebugRenderer, Camera
│   ├── effects/            # ParticleSystem, ScreenShake, AnimationController
│   ├── audio/              # AudioEngine (Web Audio API procedural)
│   ├── input/              # InputManager (P1/P2 + codificação em bitmask 8-bit)
│   └── __tests__/          # 9 suítes Vitest (38 testes automatizados)
├── screens/                # Camada A — Telas (home-shell, game-test, online, sprite-check)
├── ui/                     # GameHUD (adaptativo 2/4/6 cards) e GameControls
└── styles/                 # CSS modular 16-bit (base, game, online, sprite-check)
scripts/
└── extract-sprites.mjs     # Pipeline dev-only (Sharp) para extrair sprites de public/assets/roster-sheet.jpg
```

---

## Rotas da Aplicação

| Rota | Descrição |
| --- | --- |
| `/` | Tela inicial com visão geral e atalhos para os modos de jogo. |
| `/game-test` | Combate local **1v1 / 2v2 / 3v3**, configuração de times, Fogo Amigo, 16 lutadores, 4 arenas e IA de CPU. |
| `/online` | Lobby e duelo **Multiplayer P2P / LAN** via WebRTC (`?room=SVC-XXXX`). |
| `/sprite-check` | Ferramenta dev para inspeção visual dos 16 spritesheets e 80 poses extraídas. |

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
| Esquiva (*i-frames*) | `Shift` | `Enter` ou `;` |
| Inspeção de Hitbox / Hurtbox / Projéteis | `F3` | `F3` |

> No modo `/online`, cada jogador pode usar tanto o layout do P1 (`WASD + F/G/H + Shift`) quanto o layout do P2 (`Setas + J/K/L + Enter`).

---

## Como Rodar Localmente

Requisitos: **Node.js 20+** e npm.

```bash
# 1. Instalar dependências
npm install

# 2. Rodar servidor de desenvolvimento (http://localhost:5173)
npm run dev
```

### Scripts Disponíveis

| Comando | Ação |
| --- | --- |
| `npm run dev` | Inicia o Vite dev server com HMR. |
| `npm run typecheck` | Executa verificação estrita de tipos (`tsc --noEmit`). |
| `npm test` | Executa todas as 9 suítes de testes automatizados (Vitest). |
| `npm run build` | Valida tipos e gera o bundle de produção em `dist/`. |
| `npm run preview` | Pré-visualiza localmente o build de produção. |
| `npm run extract:sprites` | Re-extrai os sprites e retratos a partir de `public/assets/roster-sheet.jpg` (dev-only). |

> No Windows PowerShell com política de execução restrita, use `npm.cmd` e `npx.cmd`.

---

## Deploy na Vercel & Multiplayer na Mesma Rede (LAN)

O projeto é 100% estático e inclui `vercel.json` com rewrite SPA para todas as rotas (`/game-test`, `/online`, `/sprite-check`).

1. Publique o repositório na Vercel (build command: `npm run build`, output: `dist`).
2. Na **Máquina 1 (Host)**, abra `/online` e clique em **Criar Nova Sala** para gerar um código `SVC-XXXX` e o link direto.
3. Na **Máquina 2 (Guest)**, abra o link direto (`/online?room=SVC-XXXX`) ou digite o código e clique em **Conectar**.
4. Na mesma rede Wi-Fi/LAN, o WebRTC negocia automaticamente rota direta (*host candidate*) com latência mínima.

https://super-vibe-coder-4prhwjycd-lucas-f69a.vercel.app/online
