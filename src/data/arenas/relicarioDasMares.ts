import type { ArenaDefinition } from '../../engine/types';

/**
 * Arena 6: Relicário das Marés — Sunken Pearl Current Arena.
 * - Solid coral-stone sanctum at y=632 (width 880u, wallJumpable piers).
 * - Low central tide deck at y=496 (Δy = 136u < 154.5u min single-jump apex).
 * - Flanking upper reef ledges at y=362 (Δy = 134u above center deck).
 * - Dynamic hazard: Corrente Invertida (alternating horizontal current stream).
 * - Exclusive power-up: Pérola de Maré.
 */
export const RELICARIO_DAS_MARES: ArenaDefinition = {
  id: 'relicario_das_mares',
  name: 'Relicário das Marés',
  subtitle: 'Santuário submerso de correntes invertidas • Pérola de Maré',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 60,
    right: 1540,
    top: 40,
    bottom: 900,
  },
  cameraZoomLimits: {
    min: 0.6,
    max: 1.16,
  },
  blastZones: {
    left: -280,
    right: 1880,
    top: -280,
    bottom: 1180,
  },
  abyssY: 960,
  spawnPoints: [
    { x: 580, y: 632 },
    { x: 1020, y: 632 },
  ],
  respawnPoints: [
    { x: 640, y: 270 },
    { x: 960, y: 270 },
  ],
  teamSpawnPoints: {
    blue: [
      { x: 540, y: 632 },
      { x: 435, y: 632 },
      { x: 700, y: 496 },
    ],
    red: [
      { x: 1060, y: 632 },
      { x: 1165, y: 632 },
      { x: 900, y: 496 },
    ],
  },
  teamRespawnPoints: {
    blue: [
      { x: 620, y: 265 },
      { x: 500, y: 285 },
      { x: 710, y: 245 },
    ],
    red: [
      { x: 980, y: 265 },
      { x: 1100, y: 285 },
      { x: 890, y: 245 },
    ],
  },
  platforms: [
    {
      id: 'relicario_main',
      x: 360,
      y: 632,
      width: 880,
      height: 150,
      kind: 'solid',
      wallJumpable: true,
    },
    {
      id: 'relicario_mid',
      x: 640,
      y: 496,
      width: 320,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'relicario_left',
      x: 410,
      y: 362,
      width: 210,
      height: 18,
      kind: 'semisolid',
    },
    {
      id: 'relicario_right',
      x: 980,
      y: 362,
      width: 210,
      height: 18,
      kind: 'semisolid',
    },
  ],
  ledges: [
    {
      id: 'relicario_ledge_left',
      platformId: 'relicario_main',
      position: { x: 360, y: 632 },
      side: 'left',
    },
    {
      id: 'relicario_ledge_right',
      platformId: 'relicario_main',
      position: { x: 1240, y: 632 },
      side: 'right',
    },
  ],
  palette: {
    skyTop: '#061a24',
    skyBottom: '#0f3c4c',
    horizonGlow: '#2ec4b6',
    farSilhouette: '#0b2b36',
    midArchitecture: '#134452',
    stonePrimary: '#285e6b',
    stoneHighlight: '#67b5bd',
    stoneShadow: '#0d262e',
    runeAccent: '#6fffe9',
    ambientParticle: '#9ffcf0',
  },
};
