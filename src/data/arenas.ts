import type { ArenaDefinition } from '../engine/types';

export const BASTILHA_FLUTUANTE: ArenaDefinition = {
  id: 'bastilha_flutuante',
  name: 'Bastilha Flutuante',
  subtitle: 'Ruínas suspensas sobre o éter carmesim • Layout Battlefield',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 70,
    right: 1530,
    top: 50,
    bottom: 900,
  },
  blastZones: {
    left: -240,
    right: 1840,
    top: -260,
    bottom: 1180,
  },
  spawnPoints: [
    { x: 600, y: 620 },
    { x: 1000, y: 620 },
  ],
  respawnPoints: [
    { x: 640, y: 270 },
    { x: 960, y: 270 },
  ],
  teamSpawnPoints: {
    blue: [
      { x: 560, y: 620 },
      { x: 455, y: 620 },
      { x: 560, y: 475 },
    ],
    red: [
      { x: 1040, y: 620 },
      { x: 1145, y: 620 },
      { x: 1040, y: 475 },
    ],
  },
  teamRespawnPoints: {
    blue: [
      { x: 620, y: 265 },
      { x: 510, y: 285 },
      { x: 710, y: 245 },
    ],
    red: [
      { x: 980, y: 265 },
      { x: 1090, y: 285 },
      { x: 890, y: 245 },
    ],
  },
  platforms: [
    {
      id: 'bastilha_main',
      x: 380,
      y: 620,
      width: 840,
      height: 68,
      kind: 'solid',
    },
    {
      id: 'bastilha_left',
      x: 450,
      y: 475,
      width: 220,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'bastilha_right',
      x: 930,
      y: 475,
      width: 220,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'bastilha_top',
      x: 680,
      y: 335,
      width: 240,
      height: 18,
      kind: 'semisolid',
    },
  ],
  palette: {
    skyTop: '#090812',
    skyBottom: '#201324',
    horizonGlow: '#7a252a',
    farSilhouette: '#161221',
    midArchitecture: '#231c30',
    stonePrimary: '#3a3548',
    stoneHighlight: '#6b627d',
    stoneShadow: '#1b1824',
    runeAccent: '#44d6e8',
    ambientParticle: '#e8c776',
  },
};

export const PONTE_DO_ABISMO: ArenaDefinition = {
  id: 'ponte_do_abismo',
  name: 'Ponte do Abismo',
  subtitle: 'Arcada ancestral sobre a fenda abissal • Duelo Plano',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 70,
    right: 1530,
    top: 70,
    bottom: 900,
  },
  blastZones: {
    left: -240,
    right: 1840,
    top: -260,
    bottom: 1180,
  },
  spawnPoints: [
    { x: 580, y: 630 },
    { x: 1020, y: 630 },
  ],
  respawnPoints: [
    { x: 640, y: 360 },
    { x: 960, y: 360 },
  ],
  teamSpawnPoints: {
    blue: [
      { x: 620, y: 630 },
      { x: 500, y: 630 },
      { x: 400, y: 630 },
    ],
    red: [
      { x: 980, y: 630 },
      { x: 1100, y: 630 },
      { x: 1200, y: 630 },
    ],
  },
  teamRespawnPoints: {
    blue: [
      { x: 640, y: 355 },
      { x: 520, y: 375 },
      { x: 730, y: 335 },
    ],
    red: [
      { x: 960, y: 355 },
      { x: 1080, y: 375 },
      { x: 870, y: 335 },
    ],
  },
  platforms: [
    {
      id: 'abismo_bridge',
      x: 340,
      y: 630,
      width: 920,
      height: 76,
      kind: 'solid',
    },
  ],
  palette: {
    skyTop: '#08070b',
    skyBottom: '#260f14',
    horizonGlow: '#b83227',
    farSilhouette: '#150d13',
    midArchitecture: '#24151d',
    stonePrimary: '#3d2f35',
    stoneHighlight: '#735860',
    stoneShadow: '#1a1115',
    runeAccent: '#de4538',
    ambientParticle: '#ff7a45',
  },
};

export const SANTUARIO_DAS_RUINAS: ArenaDefinition = {
  id: 'santuario_das_ruinas',
  name: 'Santuário das Ruínas',
  subtitle: 'Templo ancestral coberto de musgo • Controle Aéreo & Ângulos',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 60,
    right: 1540,
    top: 40,
    bottom: 900,
  },
  blastZones: {
    left: -250,
    right: 1850,
    top: -280,
    bottom: 1180,
  },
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
      { x: 375, y: 445 },
    ],
    red: [
      { x: 960, y: 625 },
      { x: 1075, y: 625 },
      { x: 1225, y: 445 },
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
      height: 66,
      kind: 'solid',
    },
    {
      id: 'santuario_left_high',
      x: 260,
      y: 445,
      width: 230,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'santuario_right_high',
      x: 1110,
      y: 445,
      width: 230,
      height: 18,
      kind: 'semisolid',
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

export const FORJA_VULCANICA: ArenaDefinition = {
  id: 'forja_vulcanica',
  name: 'Forja Vulcânica',
  subtitle: 'Bigorna titânica sobre rio de magma • Pressão em Níveis',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 60,
    right: 1540,
    top: 45,
    bottom: 910,
  },
  blastZones: {
    left: -240,
    right: 1840,
    top: -270,
    bottom: 1170,
  },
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
      height: 70,
      kind: 'solid',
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
      y: 345,
      width: 180,
      height: 18,
      kind: 'semisolid',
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

export const ARENAS: readonly ArenaDefinition[] = [
  BASTILHA_FLUTUANTE,
  PONTE_DO_ABISMO,
  SANTUARIO_DAS_RUINAS,
  FORJA_VULCANICA,
];

export function getArenaById(id: string): ArenaDefinition {
  const found = ARENAS.find((arena) => arena.id === id);
  return found ?? BASTILHA_FLUTUANTE;
}
