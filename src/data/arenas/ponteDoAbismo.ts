import type { ArenaDefinition } from '../../engine/types';

/**
 * Arena 2: Ponte do Abismo — Flat Neutral Duel Stage (Final Destination Archetype).
 * - Wide solid bridge at y=630 (width 920u) with vertical wall-jumpable bridge piers.
 * - Zero overhead platforms: emphasizes pure footsies, dash-dancing, and Samurai spacing.
 */
export const PONTE_DO_ABISMO: ArenaDefinition = {
  id: 'ponte_do_abismo',
  name: 'Ponte do Abismo',
  subtitle: 'Arcada ancestral sobre a fenda abissal • Duelo Plano & Wall-Recovery',
  worldWidth: 1600,
  worldHeight: 960,
  cameraBounds: {
    left: 70,
    right: 1530,
    top: 70,
    bottom: 900,
  },
  cameraZoomLimits: {
    min: 0.62,
    max: 1.18,
  },
  blastZones: {
    left: -260,
    right: 1860,
    top: -280,
    bottom: 1180,
  },
  abyssY: 960,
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
      height: 165,
      kind: 'solid',
      wallJumpable: true,
    },
  ],
  ledges: [
    {
      id: 'abismo_ledge_left',
      platformId: 'abismo_bridge',
      position: { x: 340, y: 630 },
      side: 'left',
    },
    {
      id: 'abismo_ledge_right',
      platformId: 'abismo_bridge',
      position: { x: 1260, y: 630 },
      side: 'right',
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
