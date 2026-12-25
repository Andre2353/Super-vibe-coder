export type SpriteStateName = 'IDLE' | 'RUN' | 'JUMP' | 'ATTACK' | 'HURT';

export interface SourceBoundingBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpriteStateFrame {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  sourceBBox: SourceBoundingBox;
}

export interface FighterGridCell {
  row: number;
  col: number;
}

export interface FighterSpriteEntry {
  id: string;
  name: string;
  gridCell?: FighterGridCell;
  spritesheet: string;
  portrait: string;
  sheetWidth: number;
  sheetHeight: number;
  frameWidth: number;
  frameHeight: number;
  stateCount: number;
  anchor: {
    x: number;
    y: number;
  };
  states: Record<SpriteStateName, SpriteStateFrame>;
}

export interface SpritesManifest {
  version: string;
  source: string;
  atlas?: string;
  sourceDimensions: {
    width: number;
    height: number;
  };
  frameWidth: number;
  frameHeight: number;
  portraitSize: number;
  states: SpriteStateName[];
  grid: {
    rows: number[];
    columns: number[];
  };
  fighters: FighterSpriteEntry[];
}
