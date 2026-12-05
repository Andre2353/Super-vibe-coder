import { getDamageColorTier } from '../engine/combat/DamageSystem';
import type { MatchHudSnapshot, PlayerHudSnapshot } from '../engine/types';

interface PlayerCardRefs {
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
  lastSpecialKey: string;
}

/**
 * Selective DOM HUD updater (Layer A).
 * Creates its DOM subtree once and mutates only changed text/attributes.
 */
export class GameHUD {
  public readonly element: HTMLElement;

  private readonly arenaLabel: HTMLElement;
  private readonly statusBadge: HTMLElement;
  private readonly bannerOverlay: HTMLElement;
  private readonly bannerTitle: HTMLElement;
  private readonly bannerSubtitle: HTMLElement;
  private readonly rematchBtn: HTMLButtonElement;
  private readonly cards: [PlayerCardRefs, PlayerCardRefs];

  private lastArenaName = '';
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

    this.statusBadge = document.createElement('span');
    this.statusBadge.className = 'game-hud__status';

    topStrip.append(this.arenaLabel, this.statusBadge);

    const cardsRow = document.createElement('div');
    cardsRow.className = 'game-hud__cards';

    const p1Card = this.createPlayerCard(1);
    const p2Card = this.createPlayerCard(2);
    this.cards = [p1Card, p2Card];
    cardsRow.append(p1Card.root, p2Card.root);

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
    this.element.append(topStrip, cardsRow, this.bannerOverlay);
  }

  public update(snapshot: MatchHudSnapshot): void {
    if (snapshot.arenaName !== this.lastArenaName) {
      this.lastArenaName = snapshot.arenaName;
      this.arenaLabel.textContent = `Arena: ${snapshot.arenaName}`;
    }

    const phaseKey = `${snapshot.phase}|${snapshot.outcome ?? ''}|${snapshot.debugEnabled ? 'dbg' : ''}`;
    if (phaseKey !== this.lastPhaseKey) {
      this.lastPhaseKey = phaseKey;
      this.updateMatchBannerAndStatus(snapshot);
    }

    this.updatePlayerCard(this.cards[0], snapshot.players[0]);
    this.updatePlayerCard(this.cards[1], snapshot.players[1]);
  }

  public destroy(): void {
    this.rematchBtn.removeEventListener('click', this.handleRematchClick);
  }

  private readonly handleRematchClick = (): void => {
    this.onRematch();
  };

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
        const winnerSlot = snapshot.winnerId ?? 1;
        const winner = snapshot.players[winnerSlot - 1]!;
        this.bannerTitle.textContent = `Vitória — P${winner.id}!`;
        this.bannerSubtitle.textContent = `${winner.displayName} venceu com ${winner.stocks} stock(s) restante(s).`;
      }
      this.rematchBtn.textContent = 'Jogar Novamente';
    } else {
      this.statusBadge.textContent = `EM COMBATE • 60 HZ${dbgSuffix}`;
      this.statusBadge.dataset.phase = 'fighting';
      this.bannerOverlay.hidden = true;
    }
  }

  private createPlayerCard(slot: 1 | 2): PlayerCardRefs {
    const root = document.createElement('article');
    root.className = `hud-card hud-card--p${slot}`;

    const portrait = document.createElement('img');
    portrait.className = 'hud-card__portrait pixel-art';
    portrait.alt = `Retrato P${slot}`;

    const info = document.createElement('div');
    info.className = 'hud-card__info';

    const headerLine = document.createElement('div');
    headerLine.className = 'hud-card__head';

    const tag = document.createElement('span');
    tag.className = 'hud-card__slot';
    tag.textContent = `P${slot}`;

    const name = document.createElement('span');
    name.className = 'hud-card__name';

    const badge = document.createElement('span');
    badge.className = 'hud-card__invuln';
    badge.textContent = 'INVULN';
    badge.hidden = true;

    headerLine.append(tag, name, badge);

    const stocks = document.createElement('div');
    stocks.className = 'hud-card__stocks';
    stocks.setAttribute('aria-label', `Stocks de P${slot}`);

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
      lastSlotTag: `P${slot}`,
      lastName: '',
      lastDamage: -1,
      lastStocksKey: '',
      lastInvuln: false,
      lastSpecialKey: '',
    };
  }

  private updatePlayerCard(refs: PlayerCardRefs, snap: PlayerHudSnapshot): void {
    const slotText = snap.isCpu ? 'CPU' : `P${snap.id}`;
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

    if (snap.damage !== refs.lastDamage) {
      refs.lastDamage = snap.damage;
      refs.damage.textContent = `${snap.damage}%`;
      refs.damage.dataset.tier = getDamageColorTier(snap.damage);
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
