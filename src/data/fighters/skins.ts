import type { PlayerRuntime } from '../../engine/types';

export interface FighterSkinSpec {
  readonly id: string;
  readonly label: string;
  readonly rimColor: string;
  readonly auraColor: string;
  readonly isBossVariant?: boolean;
}

/**
 * Final-boss visual aura & rim variant for Samurai when controlled by `hard` CPU.
 */
export const SAMURAI_FINAL_BOSS_SKIN: FighterSkinSpec = {
  id: 'samurai_eclipse_boss',
  label: 'Samurai • Eclipse Carmesim (Boss)',
  rimColor: '#ffd166',
  auraColor: '#ff2a55',
  isBossVariant: true,
};

/**
 * Alternate competitive palettes / mirror-match skins for all 16 canonical fighters.
 * Keeps silhouettes crisp and readable in 3v3 chaotic matches.
 */
export const FIGHTER_ALT_SKINS: Readonly<Record<string, FighterSkinSpec>> = {
  samurai: {
    id: 'samurai_ivory_ronin',
    label: 'Ronin de Marfim',
    rimColor: '#dce6f2',
    auraColor: '#f45d75',
  },
  elfo: {
    id: 'elfo_autumn_warden',
    label: 'Guardião do Outono',
    rimColor: '#ffe082',
    auraColor: '#44f2ff',
  },
  elfo_negro: {
    id: 'elfo_negro_moonblade',
    label: 'Lâmina Lunar',
    rimColor: '#9bf5ff',
    auraColor: '#a27bff',
  },
  assassino: {
    id: 'assassino_ash_viper',
    label: 'Víbora de Cinzas',
    rimColor: '#ff8a65',
    auraColor: '#ff4d6d',
  },
  monge: {
    id: 'monge_jade_temple',
    label: 'Templo de Jade',
    rimColor: '#7dffdf',
    auraColor: '#44f2c8',
  },
  barbaro: {
    id: 'barbaro_frost_fang',
    label: 'Presa Glacial',
    rimColor: '#80d8ff',
    auraColor: '#ff8a3d',
  },
  ogro: {
    id: 'ogro_iron_hide',
    label: 'Pele de Ferro',
    rimColor: '#cfd8dc',
    auraColor: '#b4e856',
  },
  cavalheiro: {
    id: 'cavalheiro_royal_cobalt',
    label: 'Cobalto Real',
    rimColor: '#ffd166',
    auraColor: '#7db8ff',
  },
  paladino: {
    id: 'paladino_solar_dawn',
    label: 'Aurora Solar',
    rimColor: '#fff59d',
    auraColor: '#ffe066',
  },
  necromante: {
    id: 'necromante_soul_ember',
    label: 'Brasa de Almas',
    rimColor: '#69f0ae',
    auraColor: '#48f2b3',
  },
  mago: {
    id: 'mago_starlight',
    label: 'Luz Estelar',
    rimColor: '#82b1ff',
    auraColor: '#7aa8ff',
  },
  cronomante: {
    id: 'cronomante_paradox',
    label: 'Paradoxo Dourado',
    rimColor: '#facc15',
    auraColor: '#38bdf8',
  },
  ladino: {
    id: 'ladino_night_market',
    label: 'Manto Noturno',
    rimColor: '#ffab40',
    auraColor: '#ffb347',
  },
  valkyrie: {
    id: 'valkyrie_storm_wing',
    label: 'Asa da Tempestade',
    rimColor: '#b3e5fc',
    auraColor: '#ffd966',
  },
  druida: {
    id: 'druida_blood_oak',
    label: 'Carvalho Carmim',
    rimColor: '#ff8a65',
    auraColor: '#67d66e',
  },
  golem: {
    id: 'golem_obsidian_core',
    label: 'Núcleo de Obsidiana',
    rimColor: '#ffab40',
    auraColor: '#ff7b36',
  },
};

/**
 * Resolves whether a fighter displays the Samurai Final Boss aura or an alternate
 * mirror-match rim/aura skin in chaotic 3v3 battles.
 */
export function resolveFighterSkin(
  player: PlayerRuntime,
  isDuplicateCharacter: boolean
): FighterSkinSpec | null {
  if (
    player.characterId === 'samurai' &&
    player.controlType === 'cpu' &&
    player.cpuDifficulty === 'hard'
  ) {
    return SAMURAI_FINAL_BOSS_SKIN;
  }
  if (isDuplicateCharacter) {
    return FIGHTER_ALT_SKINS[player.characterId] ?? null;
  }
  return null;
}
