import type { ArenaDefinition } from '../../engine/types';

/**
 * Arena 3: Santuário das Ruínas — Compact Center + Outrigger Aerial Platforms.
 * - Compact central altar at y=625 (width 660u, wall-jumpable stone faces).
 * - Flanking outrigger semisolids at y=480 (Δy = 145u < 154.5u single-jump apex),
 *   creating off-stage aerial skirmishes and edge-guarding angles.
 */
export const SANTUARIO_DAS_RUINAS: ArenaDefinition = {
  id: 'santuario_das_ruinas',
  name: 'Santuário das Ruínas',
  subtitle: 'Templo ancestral coberto de musgo • Controle Aéreo & Edgeguard',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 60,
    right: 1540,
    top: 40,
    bottom: 900,
  },
  cameraZoomLimits: {
    min: 0.58,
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
    { x: 620, y: 625 },
    { x: 980, y: 625 },
  ],
  respawnPoints: [
    { x: 640, y: 310 },
    { x: 960, y: 310 },
  ],
  teamSpawnPoints: {
    blue: [
      { x: 640, y: 625 },
      { x: 525, y: 625 },
      { x: 375, y: 480 },
    ],
    red: [
      { x: 960, y: 625 },
      { x: 1075, y: 625 },
      { x: 1225, y: 480 },
    ],
  },
  teamRespawnPoints: {
    blue: [
      { x: 630, y: 300 },
      { x: 500, y: 315 },
      { x: 720, y: 280 },
    ],
    red: [
      { x: 970, y: 300 },
      { x: 1100, y: 315 },
      { x: 880, y: 280 },
    ],
  },
  platforms: [
    {
      id: 'santuario_main',
      x: 470,
      y: 625,
      width: 660,
      height: 150,
      kind: 'solid',
      wallJumpable: true,
    },
    {
      id: 'santuario_left_high',
      x: 260,
      y: 480,
      width: 230,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'santuario_right_high',
      x: 1110,
      y: 480,
      width: 230,
      height: 18,
      kind: 'semisolid',
    },
  ],
  ledges: [
    {
      id: 'santuario_ledge_left',
      platformId: 'santuario_main',
      position: { x: 470, y: 625 },
      side: 'left',
    },
    {
      id: 'santuario_ledge_right',
      platformId: 'santuario_main',
      position: { x: 1130, y: 625 },
      side: 'right',
    },
  ],
  palette: {
    skyTop: '#071112',
    skyBottom: '#132724',
    horizonGlow: '#296b59',
    farSilhouette: '#0d1c1b',
    midArchitecture: '#18302c',
    stonePrimary: '#364542',
    stoneHighlight: '#678079',
    stoneShadow: '#16211f',
    runeAccent: '#5cf2b0',
    ambientParticle: '#9bf5c8',
  },
};
