import type { ArenaDefinition } from '../../engine/types';

/**
 * Arena 5: Catedral do Eclipse — Gothic Pendulum Arena.
 * - Solid nave floor at y=624 (width 860u, wallJumpable side buttresses).
 * - Two mid side balconies at y=488 (Δy = 136u < 154.5u min single-jump apex).
 * - Elevated choir arch at y=352 (Δy = 136u above balconies).
 * - Dynamic hazard: Janela de Contrapeso (swinging eclipse bell pendulum).
 * - Exclusive power-up: Prisma do Criador.
 */
export const CATEDRAL_DO_ECLIPSE: ArenaDefinition = {
  id: 'catedral_do_eclipse',
  name: 'Catedral do Eclipse',
  subtitle: 'Vitral eclipsado & pêndulo de contrapeso • Prisma do Criador',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 70,
    right: 1530,
    top: 40,
    bottom: 900,
  },
  cameraZoomLimits: {
    min: 0.6,
    max: 1.16,
  },
  blastZones: {
    left: -270,
    right: 1870,
    top: -290,
    bottom: 1180,
  },
  abyssY: 960,
  spawnPoints: [
    { x: 590, y: 624 },
    { x: 1010, y: 624 },
  ],
  respawnPoints: [
    { x: 650, y: 268 },
    { x: 950, y: 268 },
  ],
  teamSpawnPoints: {
    blue: [
      { x: 550, y: 624 },
      { x: 445, y: 624 },
      { x: 540, y: 488 },
    ],
    red: [
      { x: 1050, y: 624 },
      { x: 1155, y: 624 },
      { x: 1060, y: 488 },
    ],
  },
  teamRespawnPoints: {
    blue: [
      { x: 630, y: 265 },
      { x: 520, y: 290 },
      { x: 720, y: 245 },
    ],
    red: [
      { x: 970, y: 265 },
      { x: 1080, y: 290 },
      { x: 880, y: 245 },
    ],
  },
  platforms: [
    {
      id: 'catedral_main',
      x: 370,
      y: 624,
      width: 860,
      height: 150,
      kind: 'solid',
      wallJumpable: true,
    },
    {
      id: 'catedral_left',
      x: 420,
      y: 488,
      width: 240,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'catedral_right',
      x: 940,
      y: 488,
      width: 240,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'catedral_choir',
      x: 690,
      y: 352,
      width: 220,
      height: 18,
      kind: 'semisolid',
    },
  ],
  ledges: [
    {
      id: 'catedral_ledge_left',
      platformId: 'catedral_main',
      position: { x: 370, y: 624 },
      side: 'left',
    },
    {
      id: 'catedral_ledge_right',
      platformId: 'catedral_main',
      position: { x: 1230, y: 624 },
      side: 'right',
    },
  ],
  palette: {
    skyTop: '#0d0917',
    skyBottom: '#2d1c3d',
    horizonGlow: '#d98a36',
    farSilhouette: '#1a1326',
    midArchitecture: '#2a203b',
    stonePrimary: '#473d59',
    stoneHighlight: '#8f80a8',
    stoneShadow: '#1e1829',
    runeAccent: '#ffd166',
    ambientParticle: '#f7d774',
  },
};
