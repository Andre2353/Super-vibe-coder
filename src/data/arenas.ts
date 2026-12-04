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

export const ARENAS: readonly ArenaDefinition[] = [
  BASTILHA_FLUTUANTE,
  PONTE_DO_ABISMO,
];

export function getArenaById(id: string): ArenaDefinition {
  const found = ARENAS.find((arena) => arena.id === id);
  return found ?? BASTILHA_FLUTUANTE;
}
