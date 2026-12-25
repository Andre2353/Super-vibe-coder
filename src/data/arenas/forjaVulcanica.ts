import type { ArenaDefinition } from '../../engine/types';

/**
 * Arena 4: Forja Vulcânica — Wide 3v3 Team Brawler + Tiered Anvil Platforms.
 * - Broad solid forge floor at y=640 (width 940u, wall-jumpable basalt flanks).
 * - Low flanking semisolids at y=505 (Δy = 135u) + high central anvil at y=365 (Δy = 140u).
 */
export const FORJA_VULCANICA: ArenaDefinition = {
  id: 'forja_vulcanica',
  name: 'Forja Vulcânica',
  subtitle: 'Bigorna titânica sobre rio de magma • Pressão em Níveis 3v3',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 60,
    right: 1540,
    top: 45,
    bottom: 910,
  },
  cameraZoomLimits: {
    min: 0.58,
    max: 1.16,
  },
  blastZones: {
    left: -260,
    right: 1860,
    top: -285,
    bottom: 1180,
  },
  abyssY: 960,
  spawnPoints: [
    { x: 560, y: 640 },
    { x: 1040, y: 640 },
  ],
  respawnPoints: [
    { x: 640, y: 260 },
    { x: 960, y: 260 },
  ],
  teamSpawnPoints: {
    blue: [
      { x: 600, y: 640 },
      { x: 455, y: 640 },
      { x: 495, y: 505 },
    ],
    red: [
      { x: 1000, y: 640 },
      { x: 1145, y: 640 },
      { x: 1105, y: 505 },
    ],
  },
  teamRespawnPoints: {
    blue: [
      { x: 620, y: 255 },
      { x: 500, y: 275 },
      { x: 710, y: 235 },
    ],
    red: [
      { x: 980, y: 255 },
      { x: 1100, y: 275 },
      { x: 890, y: 235 },
    ],
  },
  platforms: [
    {
      id: 'forja_main',
      x: 330,
      y: 640,
      width: 940,
      height: 155,
      kind: 'solid',
      wallJumpable: true,
    },
    {
      id: 'forja_left_low',
      x: 390,
      y: 505,
      width: 210,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'forja_right_low',
      x: 1000,
      y: 505,
      width: 210,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'forja_center_high',
      x: 710,
      y: 365,
      width: 180,
      height: 18,
      kind: 'semisolid',
    },
  ],
  ledges: [
    {
      id: 'forja_ledge_left',
      platformId: 'forja_main',
      position: { x: 330, y: 640 },
      side: 'left',
    },
    {
      id: 'forja_ledge_right',
      platformId: 'forja_main',
      position: { x: 1270, y: 640 },
      side: 'right',
    },
  ],
  palette: {
    skyTop: '#0d0608',
    skyBottom: '#2e100b',
    horizonGlow: '#d9481c',
    farSilhouette: '#1c0c0d',
    midArchitecture: '#2b1514',
    stonePrimary: '#3b2c2a',
    stoneHighlight: '#6e524b',
    stoneShadow: '#1a1110',
    runeAccent: '#ff7b29',
    ambientParticle: '#ffae42',
  },
};
