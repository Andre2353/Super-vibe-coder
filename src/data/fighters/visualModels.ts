import type { AttackKind, Vector2 } from '../../engine/types';
import type { FighterGridCell } from '../../types/manifest';

export const STANDARD_FRAME_SIZE = 128;
export const STANDARD_FEET_ANCHOR: Readonly<Vector2> = { x: 0.5, y: 0.9688 };

export interface FighterPaletteSpec {
  readonly outline: string;
  readonly primary: string;
  readonly midtone: string;
  readonly highlight: string;
  readonly accent: string;
}

export interface FighterVisualModelSpec {
  readonly id: string;
  readonly gridCell: Readonly<FighterGridCell>;
  readonly frameSize: typeof STANDARD_FRAME_SIZE;
  /** Normalized feet anchor inside the 128x128 frame aligned to SweptCollisionSolver bottom-center. */
  readonly feetAnchor: Readonly<Vector2>;
  /** Normalized weapon pivot inside the 128x128 frame for smear VFX and attack alignment. */
  readonly weaponPivot: Readonly<Vector2>;
  /** Hurtbox dimensions expressed as ratios of frameSize to prevent visual/collision drift. */
  readonly hurtboxRatio: Readonly<{ widthRatio: number; heightRatio: number }>;
  /** Explicit world-space attack hitbox socket offsets relative to feetAnchor (facing +1). */
  readonly hitboxSockets: Readonly<Record<AttackKind, Readonly<Vector2>>>;
  readonly palette: FighterPaletteSpec;
}

/**
 * Single Source of Truth mapping the official 4x4 pixel-art reference grid
 * (`public/assets/roster-4x4-ref.jpg` -> `public/assets/roster-4x4-atlas.png`)
 * to explicit feet anchors, weapon pivots, hurtbox ratios, and hitbox sockets.
 */
export const FIGHTER_VISUAL_MODELS: readonly FighterVisualModelSpec[] = [
  // Row 1: Samurai | Elfo | Elfo Negro | Assassino
  {
    id: 'samurai',
    gridCell: { row: 0, col: 0 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.62, y: 0.52 },
    hurtboxRatio: { widthRatio: 46 / STANDARD_FRAME_SIZE, heightRatio: 76 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 50, y: -42 },
      ground_heavy: { x: 61.2, y: -44 },
      air_light: { x: 48, y: -40 },
      air_heavy: { x: 55.2, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#2d3447', midtone: '#4e5b73', highlight: '#dce6f2', accent: '#f45d75' },
  },
  {
    id: 'elfo',
    gridCell: { row: 0, col: 1 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.68, y: 0.44 },
    hurtboxRatio: { widthRatio: 44 / STANDARD_FRAME_SIZE, heightRatio: 74 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 47, y: -42 },
      ground_heavy: { x: 58, y: -44 },
      air_light: { x: 45, y: -40 },
      air_heavy: { x: 52, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#3b6b35', midtone: '#679c4c', highlight: '#f2d98d', accent: '#44f2ff' },
  },
  {
    id: 'elfo_negro',
    gridCell: { row: 0, col: 2 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.64, y: 0.5 },
    hurtboxRatio: { widthRatio: 44 / STANDARD_FRAME_SIZE, heightRatio: 74 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 40, y: -42 },
      ground_heavy: { x: 50, y: -44 },
      air_light: { x: 38, y: -40 },
      air_heavy: { x: 46, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#2a2238', midtone: '#4d3e66', highlight: '#c9b3ff', accent: '#a27bff' },
  },
  {
    id: 'assassino',
    gridCell: { row: 0, col: 3 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.66, y: 0.56 },
    hurtboxRatio: { widthRatio: 42 / STANDARD_FRAME_SIZE, heightRatio: 72 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 40, y: -42 },
      ground_heavy: { x: 50, y: -44 },
      air_light: { x: 38, y: -40 },
      air_heavy: { x: 46, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#242126', midtone: '#5c2630', highlight: '#b8bfc7', accent: '#ff4d6d' },
  },
  // Row 2: Monge | Bárbaro | Ogro | Cavalheiro
  {
    id: 'monge',
    gridCell: { row: 1, col: 0 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.62, y: 0.46 },
    hurtboxRatio: { widthRatio: 46 / STANDARD_FRAME_SIZE, heightRatio: 76 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 40, y: -42 },
      ground_heavy: { x: 50, y: -44 },
      air_light: { x: 38, y: -40 },
      air_heavy: { x: 46, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#9e471e', midtone: '#db7a29', highlight: '#f2c199', accent: '#44f2c8' },
  },
  {
    id: 'barbaro',
    gridCell: { row: 1, col: 1 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.69, y: 0.54 },
    hurtboxRatio: { widthRatio: 52 / STANDARD_FRAME_SIZE, heightRatio: 78 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 48, y: -42 },
      ground_heavy: { x: 58.8, y: -46 },
      air_light: { x: 46, y: -40 },
      air_heavy: { x: 52.8, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#5e3c26', midtone: '#9e6844', highlight: '#cfd6de', accent: '#de4538' },
  },
  {
    id: 'ogro',
    gridCell: { row: 1, col: 2 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.64, y: 0.34 },
    hurtboxRatio: { widthRatio: 58 / STANDARD_FRAME_SIZE, heightRatio: 82 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 50, y: -42 },
      ground_heavy: { x: 61.2, y: -46 },
      air_light: { x: 48, y: -40 },
      air_heavy: { x: 55.2, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#456128', midtone: '#6e943e', highlight: '#c9b38b', accent: '#e8c776' },
  },
  {
    id: 'cavalheiro',
    gridCell: { row: 1, col: 3 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.66, y: 0.56 },
    hurtboxRatio: { widthRatio: 50 / STANDARD_FRAME_SIZE, heightRatio: 76 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 44, y: -42 },
      ground_heavy: { x: 54.8, y: -44 },
      air_light: { x: 42, y: -40 },
      air_heavy: { x: 50.8, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#394657', midtone: '#6b7e94', highlight: '#c9d7e6', accent: '#6ce8ff' },
  },
  // Row 3: Paladino | Necromante | Mago | Cronomante
  {
    id: 'paladino',
    gridCell: { row: 2, col: 0 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.72, y: 0.6 },
    hurtboxRatio: { widthRatio: 52 / STANDARD_FRAME_SIZE, heightRatio: 78 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 49, y: -42 },
      ground_heavy: { x: 60, y: -46 },
      air_light: { x: 47, y: -40 },
      air_heavy: { x: 54, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#8c96a6', midtone: '#d4d9e0', highlight: '#fff2a6', accent: '#ffd966' },
  },
  {
    id: 'necromante',
    gridCell: { row: 2, col: 1 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.74, y: 0.36 },
    hurtboxRatio: { widthRatio: 44 / STANDARD_FRAME_SIZE, heightRatio: 74 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 46, y: -42 },
      ground_heavy: { x: 56.8, y: -44 },
      air_light: { x: 44, y: -40 },
      air_heavy: { x: 50.8, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#2d2138', midtone: '#543b66', highlight: '#99e6b3', accent: '#88f274' },
  },
  {
    id: 'mago',
    gridCell: { row: 2, col: 2 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.28, y: 0.42 },
    hurtboxRatio: { widthRatio: 44 / STANDARD_FRAME_SIZE, heightRatio: 74 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 47, y: -42 },
      ground_heavy: { x: 58, y: -44 },
      air_light: { x: 45, y: -40 },
      air_heavy: { x: 52, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#264473', midtone: '#4674b8', highlight: '#dbe6f5', accent: '#7aa8ff' },
  },
  {
    id: 'cronomante',
    gridCell: { row: 2, col: 3 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.66, y: 0.44 },
    hurtboxRatio: { widthRatio: 44 / STANDARD_FRAME_SIZE, heightRatio: 74 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 45, y: -42 },
      ground_heavy: { x: 55.6, y: -44 },
      air_light: { x: 43, y: -40 },
      air_heavy: { x: 49.6, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#1e1b4b', midtone: '#38bdf8', highlight: '#e0f2fe', accent: '#facc15' },
  },
  // Row 4: Ladino | Valquíria | Druida | Golem
  {
    id: 'ladino',
    gridCell: { row: 3, col: 0 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.64, y: 0.56 },
    hurtboxRatio: { widthRatio: 44 / STANDARD_FRAME_SIZE, heightRatio: 73 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 43, y: -42 },
      ground_heavy: { x: 53.6, y: -44 },
      air_light: { x: 41, y: -40 },
      air_heavy: { x: 49.6, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#382a20', midtone: '#694e3a', highlight: '#c9d1d9', accent: '#d49b54' },
  },
  {
    id: 'valkyrie',
    gridCell: { row: 3, col: 1 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.34, y: 0.34 },
    hurtboxRatio: { widthRatio: 46 / STANDARD_FRAME_SIZE, heightRatio: 76 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 45, y: -42 },
      ground_heavy: { x: 56, y: -44 },
      air_light: { x: 45, y: -40 },
      air_heavy: { x: 54, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#5e6b7a', midtone: '#a6b3c2', highlight: '#f2d080', accent: '#f7d070' },
  },
  {
    id: 'druida',
    gridCell: { row: 3, col: 2 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.72, y: 0.38 },
    hurtboxRatio: { widthRatio: 46 / STANDARD_FRAME_SIZE, heightRatio: 76 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 46, y: -42 },
      ground_heavy: { x: 56.8, y: -44 },
      air_light: { x: 44, y: -40 },
      air_heavy: { x: 50.8, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#453826', midtone: '#5b8a42', highlight: '#b8cc8e', accent: '#4cd97b' },
  },
  {
    id: 'golem',
    gridCell: { row: 3, col: 3 },
    frameSize: STANDARD_FRAME_SIZE,
    feetAnchor: STANDARD_FEET_ANCHOR,
    weaponPivot: { x: 0.78, y: 0.62 },
    hurtboxRatio: { widthRatio: 60 / STANDARD_FRAME_SIZE, heightRatio: 84 / STANDARD_FRAME_SIZE },
    hitboxSockets: {
      ground_light: { x: 51, y: -42 },
      ground_heavy: { x: 62.4, y: -46 },
      air_light: { x: 49, y: -40 },
      air_heavy: { x: 56.4, y: -38 },
    },
    palette: { outline: '#120e1a', primary: '#333036', midtone: '#59535e', highlight: '#ffae42', accent: '#ff6b2b' },
  },
];

export const FIGHTER_VISUAL_MODELS_BY_ID: Readonly<Record<string, FighterVisualModelSpec>> =
  Object.fromEntries(FIGHTER_VISUAL_MODELS.map((model) => [model.id, model]));

export function getFighterVisualModel(characterId: string): FighterVisualModelSpec | undefined {
  return FIGHTER_VISUAL_MODELS_BY_ID[characterId];
}
