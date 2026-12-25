import type { ArenaDefinition } from '../../engine/types';

/**
 * Arena 1: Bastilha Flutuante — Competitive Tri-Platform (Battlefield Archetype).
 * - Main solid stage at y=620 (width 840u, deep wall-jumpable keep walls).
 * - Lower side semisolids at y=480 (Δy = 140u < 154.5u min single-jump apex).
 * - Top central semisolid at y=340 (Δy = 140u above side platforms).
 */
export const BASTILHA_FLUTUANTE: ArenaDefinition = {
  id: 'bastilha_flutuante',
  name: 'Bastilha Flutuante',
  subtitle: 'Ruínas suspensas sobre o éter carmesim • Layout Tri-Plataforma Competitivo',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 70,
    right: 1530,
    top: 50,
    bottom: 900,
  },
  cameraZoomLimits: {
    min: 0.6,
    max: 1.16,
  },
  blastZones: {
    left: -260,
    right: 1860,
    top: -280,
    bottom: 1180,
  },
  abyssY: 960,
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
      { x: 560, y: 480 },
    ],
    red: [
      { x: 1040, y: 620 },
      { x: 1145, y: 620 },
      { x: 1040, y: 480 },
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
      height: 150,
      kind: 'solid',
      wallJumpable: true,
    },
    {
      id: 'bastilha_left',
      x: 450,
      y: 480,
      width: 220,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'bastilha_right',
      x: 930,
      y: 480,
      width: 220,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'bastilha_top',
      x: 680,
      y: 340,
      width: 240,
      height: 18,
      kind: 'semisolid',
    },
  ],
  ledges: [
    {
      id: 'bastilha_ledge_left',
      platformId: 'bastilha_main',
      position: { x: 380, y: 620 },
      side: 'left',
    },
    {
      id: 'bastilha_ledge_right',
      platformId: 'bastilha_main',
      position: { x: 1220, y: 620 },
      side: 'right',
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
