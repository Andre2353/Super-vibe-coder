import { getDamageColorTier } from '../engine/combat/DamageSystem';
import type { MatchHudSnapshot, PlayerHudSnapshot, PlayerSlot } from '../engine/types';

interface PlayerCardRefs {
  id: PlayerSlot;
  root: HTMLElement;
  portrait: HTMLImageElement;
  slotTag: HTMLElement;
  name: HTMLElement;
  damage: HTMLElement;
  stocks: HTMLElement;
  badge: HTMLElement;
  specialLabel: HTMLElement;
  specialBarFill: HTMLElement;
  lastPortrait: string;
  lastSlotTag: string;
  lastName: string;
  lastDamage: number;
  lastStocksKey: string;
  lastInvuln: boolean;
  lastEliminated: boolean;
  lastSpecialKey: string;
}

/**
 * Adaptive Selective-DOM HUD (Layer A) supporting 1v1, 2v2, 3v3, and asymmetric teams.
 * Groups fighters into Blue Team (left) vs Red Team (right), dims eliminated players,
 * and shows Team Victory + MVP stats on match end.
 */
export class GameHUD {
  public readonly element: HTMLElement;

  private readonly arenaLabel: HTMLElement;
  private readonly dynamicBadge: HTMLElement;
  private readonly statusBadge: HTMLElement;
  private readonly blueGroup: HTMLElement;
  private readonly redGroup: HTMLElement;
  private readonly cardsRow: HTMLElement;
  private readonly bannerOverlay: HTMLElement;
  private readonly bannerTitle: HTMLElement;
  private readonly bannerSubtitle: HTMLElement;
  private readonly rematchBtn: HTMLButtonElement;

  private cardRefs = new Map<PlayerSlot, PlayerCardRefs>();
  private lastLayoutKey = '';
  private lastArenaName = '';
  private lastDynamicKey = '';
  private lastPhaseKey = '';
  private readonly onRematch: () => void;

  constructor(onRematch: () => void) {
    this.onRematch = onRematch;
    this.element = document.createElement('section');
    this.element.className = 'game-hud';
    this.element.setAttribute('aria-label', 'HUD da Partida');

    const topStrip = document.createElement('div');
    topStrip.className = 'game-hud__top';

    this.arenaLabel = document.createElement('span');
    this.arenaLabel.className = 'game-hud__arena';

    this.dynamicBadge = document.createElement('span');
    this.dynamicBadge.className = 'game-hud__status';
    this.dynamicBadge.hidden = true;

    this.statusBadge = document.createElement('span');
    this.statusBadge.className = 'game-hud__status';

    topStrip.append(this.arenaLabel, this.dynamicBadge, this.statusBadge);

    this.cardsRow = document.createElement('div');
    this.cardsRow.className = 'game-hud__cards';

    this.blueGroup = document.createElement('div');
    this.blueGroup.className = 'game-hud__team game-hud__team--blue';

    this.redGroup = document.createElement('div');
    this.redGroup.className = 'game-hud__team game-hud__team--red';

    this.cardsRow.append(this.blueGroup, this.redGroup);

    this.bannerOverlay = document.createElement('div');
    this.bannerOverlay.className = 'game-hud__banner';
    this.bannerOverlay.hidden = true;

    this.bannerTitle = document.createElement('h2');
    this.bannerTitle.className = 'game-hud__banner-title';

    this.bannerSubtitle = document.createElement('p');
    this.bannerSubtitle.className = 'game-hud__banner-sub';

    this.rematchBtn = document.createElement('button');
    this.rematchBtn.type = 'button';
    this.rematchBtn.className = 'arcade-btn';
    this.rematchBtn.textContent = 'Jogar Novamente';
    this.rematchBtn.addEventListener('click', this.handleRematchClick);

    this.bannerOverlay.append(this.bannerTitle, this.bannerSubtitle, this.rematchBtn);
    this.element.append(topStrip, this.cardsRow, this.bannerOverlay);
  }

  public update(snapshot: MatchHudSnapshot): void {
    const ffTag = snapshot.friendlyFire ? ' • FOGO AMIGO ON' : '';
    const arenaText = `Arena: ${snapshot.arenaName}${ffTag}`;
    if (arenaText !== this.lastArenaName) {
      this.lastArenaName = arenaText;
      this.arenaLabel.textContent = arenaText;
    }

    const da = snapshot.dynamicArena;
    const dynamicKey =
      da && da.enabled
        ? `${da.label}|${da.minionCount}|${da.minionCountdownSec}|${da.lavaPercent}|${da.activePowerUpName ?? ''}`
        : 'off';
    if (dynamicKey !== this.lastDynamicKey) {
      this.lastDynamicKey = dynamicKey;
      if (!da || !da.enabled) {
        this.dynamicBadge.hidden = true;
      } else {
        this.dynamicBadge.hidden = false;
        const parts: string[] = [da.label];
        if (snapshot.arenaId === 'ponte_do_abismo' && da.minionCount === 0) {
          parts.push(`Cortejo em ${da.minionCountdownSec}s`);
        }
        if (da.activePowerUpName) {
          parts.push(`★ ${da.activePowerUpName}`);
        }
        this.dynamicBadge.textContent = parts.join(' • ');
      }
    }

    const layoutKey = snapshot.players.map((p) => `${p.id}:${p.team}`).join(',');
    if (layoutKey !== this.lastLayoutKey) {
      this.lastLayoutKey = layoutKey;
      this.rebuildTeamCards(snapshot.players);
    }

    const phaseKey = `${snapshot.phase}|${snapshot.outcome ?? ''}|${snapshot.winnerTeam ?? ''}|${snapshot.debugEnabled ? 'dbg' : ''}`;
    if (phaseKey !== this.lastPhaseKey) {
      this.lastPhaseKey = phaseKey;
      this.updateMatchBannerAndStatus(snapshot);
    }

    for (const p of snapshot.players) {
      const refs = this.cardRefs.get(p.id);
      if (refs) {
        this.updatePlayerCard(refs, p);
      }
    }
  }

  public destroy(): void {
    this.rematchBtn.removeEventListener('click', this.handleRematchClick);
  }

  private readonly handleRematchClick = (): void => {
    this.onRematch();
  };

  private rebuildTeamCards(players: readonly PlayerHudSnapshot[]): void {
    this.cardRefs.clear();
    this.blueGroup.replaceChildren();
    this.redGroup.replaceChildren();

    const compact = players.length > 2;
    this.cardsRow.dataset.density = players.length >= 5 ? 'six' : compact ? 'four' : 'two';

    for (const p of players) {
      const refs = this.createPlayerCard(p, compact);
      this.cardRefs.set(p.id, refs);
      if (p.team === 'blue') {
        this.blueGroup.appendChild(refs.root);
      } else {
        this.redGroup.appendChild(refs.root);
      }
    }
  }

  private updateMatchBannerAndStatus(snapshot: MatchHudSnapshot): void {
    const dbgSuffix = snapshot.debugEnabled ? ' • F3 DEBUG ATIVO' : '';
    if (snapshot.phase === 'paused') {
      this.statusBadge.textContent = `PAUSADO${dbgSuffix}`;
      this.statusBadge.dataset.phase = 'paused';
      this.bannerOverlay.hidden = false;
      this.bannerTitle.textContent = 'Partida Pausada';
      this.bannerSubtitle.textContent = 'Use Retomar na barra superior para continuar o duelo.';
      this.rematchBtn.textContent = 'Reiniciar Partida';
    } else if (snapshot.phase === 'finished') {
      this.statusBadge.textContent = `ENCERRADA${dbgSuffix}`;
      this.statusBadge.dataset.phase = 'finished';
      this.bannerOverlay.hidden = false;

      if (snapshot.outcome === 'draw') {
        this.bannerTitle.textContent = 'Empate Duplo!';
        this.bannerSubtitle.textContent = 'Eliminação simultânea no último stock.';
      } else {
        const winTeam = snapshot.winnerTeam ?? (snapshot.winnerId === 1 ? 'blue' : 'red');
        const mvp = selectMatchMvp(snapshot.players, winTeam);
        this.bannerTitle.textContent =
          winTeam === 'blue' ? 'Time Azul Venceu!' : 'Time Vermelho Venceu!';
        this.bannerSubtitle.textContent = mvp
          ? `MVP: ${mvp.displayName} (${mvp.isCpu ? `C${mvp.id}` : `P${mvp.id}`}) • ${mvp.kos} KO(s) • ${mvp.damageDealt}% dano causado`
          : 'Vitória por eliminação completa do time adversário.';
      }
      this.rematchBtn.textContent = 'Jogar Novamente';
    } else {
      this.statusBadge.textContent = `EM COMBATE • 60 HZ${dbgSuffix}`;
      this.statusBadge.dataset.phase = 'fighting';
      this.bannerOverlay.hidden = true;
    }
  }

  private createPlayerCard(snap: PlayerHudSnapshot, compact: boolean): PlayerCardRefs {
    const root = document.createElement('article');
    root.className = `hud-card hud-card--${snap.team}${compact ? ' hud-card--compact' : ''}`;

    const portrait = document.createElement('img');
    portrait.className = 'hud-card__portrait pixel-art';
    portrait.alt = `Retrato P${snap.id}`;

    const info = document.createElement('div');
    info.className = 'hud-card__info';

    const headerLine = document.createElement('div');
    headerLine.className = 'hud-card__head';

    const tag = document.createElement('span');
    tag.className = 'hud-card__slot';

    const name = document.createElement('span');
    name.className = 'hud-card__name';

    const badge = document.createElement('span');
    badge.className = 'hud-card__invuln';
    badge.textContent = 'INVULN';
    badge.hidden = true;

    headerLine.append(tag, name, badge);

    const stocks = document.createElement('div');
    stocks.className = 'hud-card__stocks';

    const specialWrap = document.createElement('div');
    specialWrap.className = 'hud-card__special';

    const specialLabel = document.createElement('span');
    specialLabel.className = 'hud-card__special-label';

    const specialBar = document.createElement('div');
    specialBar.className = 'hud-card__special-bar';

    const specialBarFill = document.createElement('div');
    specialBarFill.className = 'hud-card__special-fill';
    specialBar.appendChild(specialBarFill);
    specialWrap.append(specialLabel, specialBar);

    info.append(headerLine, stocks, specialWrap);

    const damage = document.createElement('div');
    damage.className = 'hud-card__damage';
    damage.dataset.tier = 'low';
    damage.textContent = '0%';

    root.append(portrait, info, damage);

    return {
      id: snap.id,
      root,
      portrait,
      slotTag: tag,
      name,
      damage,
      stocks,
      badge,
      specialLabel,
      specialBarFill,
      lastPortrait: '',
      lastSlotTag: '',
      lastName: '',
      lastDamage: -1,
      lastStocksKey: '',
      lastInvuln: false,
      lastEliminated: false,
      lastSpecialKey: '',
    };
  }

  private updatePlayerCard(refs: PlayerCardRefs, snap: PlayerHudSnapshot): void {
    const slotText = snap.isCpu ? `C${snap.id}` : `P${snap.id}`;
    if (slotText !== refs.lastSlotTag) {
      refs.lastSlotTag = slotText;
      refs.slotTag.textContent = slotText;
    }

    if (snap.portraitUrl !== refs.lastPortrait) {
      refs.lastPortrait = snap.portraitUrl;
      refs.portrait.src = snap.portraitUrl;
    }

    if (snap.displayName !== refs.lastName) {
      refs.lastName = snap.displayName;
      refs.name.textContent = snap.displayName;
    }

    const eliminatedChanged = snap.eliminated !== refs.lastEliminated;
    if (eliminatedChanged) {
      refs.lastEliminated = snap.eliminated;
      refs.root.dataset.eliminated = snap.eliminated ? 'true' : 'false';
    }

    if (snap.damage !== refs.lastDamage || eliminatedChanged) {
      refs.lastDamage = snap.damage;
      refs.damage.textContent = snap.eliminated ? 'KO' : `${snap.damage}%`;
      refs.damage.dataset.tier = snap.eliminated ? 'critical' : getDamageColorTier(snap.damage);
    }

    if (snap.invulnerable !== refs.lastInvuln) {
      refs.lastInvuln = snap.invulnerable;
      refs.badge.hidden = !snap.invulnerable;
    }

    const ratio =
      snap.specialMaxCooldownTicks > 0
        ? Math.max(0, Math.min(1, 1 - snap.specialCooldownTicks / snap.specialMaxCooldownTicks))
        : 1;
    const pct = Math.round(ratio * 100);
    const specialKey = `${snap.specialName}|${pct}|${snap.activeProjectiles}`;
    if (specialKey !== refs.lastSpecialKey) {
      refs.lastSpecialKey = specialKey;
      const ready = snap.specialCooldownTicks === 0;
      const projTag =
        snap.maxProjectiles > 0 ? ` [${snap.activeProjectiles}/${snap.maxProjectiles}]` : '';
      refs.specialLabel.textContent = ready
        ? `★ ${snap.specialName}${projTag}`
        : `${snap.specialName} ${(snap.specialCooldownTicks / 60).toFixed(1)}s`;
      refs.specialBarFill.style.width = `${pct}%`;
      refs.specialBarFill.dataset.ready = ready ? 'true' : 'false';
    }

    const stocksKey = `${snap.stocks}/${snap.maxStocks}`;
    if (stocksKey !== refs.lastStocksKey) {
      refs.lastStocksKey = stocksKey;
      const pips: HTMLElement[] = [];
      for (let i = 0; i < snap.maxStocks; i++) {
        const pip = document.createElement('span');
        pip.className =
          i < snap.stocks ? 'hud-stock-pip hud-stock-pip--alive' : 'hud-stock-pip';
        pips.push(pip);
      }
      refs.stocks.replaceChildren(...pips);
    }
  }
}

function selectMatchMvp(
  players: readonly PlayerHudSnapshot[],
  winnerTeam: 'blue' | 'red'
): PlayerHudSnapshot | null {
  const winners = players.filter((p) => p.team === winnerTeam);
  const pool = winners.length > 0 ? winners : players;
  if (pool.length === 0) return null;
  return [...pool].sort((a, b) => {
    if (b.kos !== a.kos) return b.kos - a.kos;
    return b.damageDealt - a.damageDealt;
  })[0]!;
}
