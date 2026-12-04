import manifestJson from '../data/sprites-manifest.json';
import type { FighterSpriteEntry, SpriteStateName, SpritesManifest } from '../types/manifest';

const manifest = manifestJson as SpritesManifest;

type BackgroundMode = 'checker-dark' | 'solid-black' | 'checker-mid';

const BG_MODES: Array<{ id: BackgroundMode; label: string }> = [
  { id: 'checker-dark', label: 'Quadriculado Escuro' },
  { id: 'solid-black', label: 'Preto Sólido' },
  { id: 'checker-mid', label: 'Contraste Médio' },
];

export function mountSpriteCheck(
  container: HTMLElement,
  navigate: (path: string) => void
): () => void {
  let zoom: 1 | 2 = 1;
  let bgIndex = 0;
  let loadedSheets = 0;
  let loadedPortraits = 0;
  let errorCount = 0;

  const root = document.createElement('main');
  root.className = 'sprite-check';
  root.dataset.zoom = String(zoom);
  root.dataset.bg = BG_MODES[bgIndex]!.id;

  const header = document.createElement('header');
  header.className = 'sprite-check__header';
  header.innerHTML = `
    <div class="sprite-check__title-group">
      <h1 class="sprite-check__title">Sprite Check — Inspeção de Assets</h1>
      <p class="sprite-check__meta">
        ${manifest.fighters.length} lutadores • ${manifest.states.length} estados (${manifest.states.join(', ')}) • Frame ${manifest.frameWidth}×${manifest.frameHeight}px • Fonte ${manifest.sourceDimensions.width}×${manifest.sourceDimensions.height}px
      </p>
    </div>
    <div class="sprite-check__controls">
      <button type="button" class="arcade-btn" data-action="toggle-zoom">Zoom: 1x (Ativar 2x)</button>
      <button type="button" class="arcade-btn arcade-btn--ghost" data-action="cycle-bg">Fundo: Quadriculado Escuro</button>
      <button type="button" class="arcade-btn arcade-btn--ghost" data-action="go-home">Voltar</button>
    </div>
  `;

  const healthBar = document.createElement('section');
  healthBar.className = 'sprite-check__health';
  healthBar.setAttribute('aria-live', 'polite');

  const sheetsBadge = document.createElement('span');
  sheetsBadge.className = 'sprite-check__health-badge';

  const portraitsBadge = document.createElement('span');
  portraitsBadge.className = 'sprite-check__health-badge';

  const errorsBadge = document.createElement('span');
  errorsBadge.className = 'sprite-check__health-badge';

  const noteSpan = document.createElement('span');
  noteSpan.textContent = 'Keyframes de estado independentes (não são quadros de animação contínua).';

  healthBar.append(sheetsBadge, portraitsBadge, errorsBadge, noteSpan);

  const updateHealthBadges = (): void => {
    sheetsBadge.textContent = `Spritesheets: ${loadedSheets}/${manifest.fighters.length}`;
    portraitsBadge.textContent = `Retratos: ${loadedPortraits}/${manifest.fighters.length}`;
    errorsBadge.textContent = errorCount === 0 ? 'Erros de carregamento: 0' : `Erros: ${errorCount}`;
    errorsBadge.classList.toggle('sprite-check__health-badge--error', errorCount > 0);
  };
  updateHealthBadges();

  const list = document.createElement('section');
  list.className = 'sprite-check__list';

  const frameElements: Array<{ el: HTMLDivElement; stateIndex: number; sheetW: number; sheetH: number }> = [];
  const preloaders: HTMLImageElement[] = [];

  manifest.fighters.forEach((fighter, idx) => {
    const row = buildFighterRow(fighter, idx + 1, frameElements, () => {
      loadedPortraits += 1;
      updateHealthBadges();
    }, () => {
      errorCount += 1;
      updateHealthBadges();
    });
    list.appendChild(row);

    const sheetProbe = new Image();
    sheetProbe.onload = () => {
      loadedSheets += 1;
      updateHealthBadges();
    };
    sheetProbe.onerror = () => {
      errorCount += 1;
      updateHealthBadges();
    };
    sheetProbe.src = fighter.spritesheet;
    preloaders.push(sheetProbe);
  });

  const applyFrameScaling = (): void => {
    root.dataset.zoom = String(zoom);
    for (const item of frameElements) {
      const w = manifest.frameWidth * zoom;
      const h = manifest.frameHeight * zoom;
      item.el.style.backgroundSize = `${item.sheetW * zoom}px ${item.sheetH * zoom}px`;
      item.el.style.backgroundPosition = `-${item.stateIndex * w}px 0px`;
      item.el.style.width = `${w}px`;
      item.el.style.height = `${h}px`;
    }
  };
  applyFrameScaling();

  root.append(header, healthBar, list);
  container.replaceChildren(root);

  const zoomBtn = header.querySelector<HTMLButtonElement>('[data-action="toggle-zoom"]');
  const bgBtn = header.querySelector<HTMLButtonElement>('[data-action="cycle-bg"]');
  const homeBtn = header.querySelector<HTMLButtonElement>('[data-action="go-home"]');

  const handleToggleZoom = (): void => {
    zoom = zoom === 1 ? 2 : 1;
    applyFrameScaling();
    if (zoomBtn) {
      zoomBtn.textContent = zoom === 2 ? 'Zoom: 2x (Voltar 1x)' : 'Zoom: 1x (Ativar 2x)';
      zoomBtn.classList.toggle('arcade-btn--active', zoom === 2);
    }
  };

  const handleCycleBg = (): void => {
    bgIndex = (bgIndex + 1) % BG_MODES.length;
    const mode = BG_MODES[bgIndex]!;
    root.dataset.bg = mode.id;
    if (bgBtn) {
      bgBtn.textContent = `Fundo: ${mode.label}`;
    }
  };

  const handleGoHome = (): void => {
    navigate('/');
  };

  zoomBtn?.addEventListener('click', handleToggleZoom);
  bgBtn?.addEventListener('click', handleCycleBg);
  homeBtn?.addEventListener('click', handleGoHome);

  return () => {
    zoomBtn?.removeEventListener('click', handleToggleZoom);
    bgBtn?.removeEventListener('click', handleCycleBg);
    homeBtn?.removeEventListener('click', handleGoHome);
    for (const img of preloaders) {
      img.onload = null;
      img.onerror = null;
    }
  };
}

function buildFighterRow(
  fighter: FighterSpriteEntry,
  orderNumber: number,
  frameElements: Array<{ el: HTMLDivElement; stateIndex: number; sheetW: number; sheetH: number }>,
  onPortraitLoad: () => void,
  onPortraitError: () => void
): HTMLElement {
  const row = document.createElement('article');
  row.className = 'fighter-row';
  row.dataset.fighterId = fighter.id;

  const head = document.createElement('div');
  head.className = 'fighter-row__head';
  head.innerHTML = `
    <div class="fighter-row__identity">
      <span class="fighter-row__index">#${String(orderNumber).padStart(2, '0')}</span>
      <h2 class="fighter-row__name">${fighter.name}</h2>
      <code class="fighter-row__id">${fighter.id}</code>
    </div>
    <span class="fighter-row__dims">Sheet ${fighter.sheetWidth}×${fighter.sheetHeight}px • Âncora (${fighter.anchor.x}, ${fighter.anchor.y})</span>
  `;

  const cells = document.createElement('div');
  cells.className = 'fighter-row__cells';

  // Portrait cell
  const portraitCell = document.createElement('div');
  portraitCell.className = 'sprite-cell';

  const portraitStage = document.createElement('div');
  portraitStage.className = 'sprite-cell__stage';

  const portraitImg = document.createElement('img');
  portraitImg.className = 'sprite-cell__portrait';
  portraitImg.src = fighter.portrait;
  portraitImg.alt = `Retrato de ${fighter.name}`;
  portraitImg.addEventListener('load', onPortraitLoad, { once: true });
  portraitImg.addEventListener('error', onPortraitError, { once: true });

  const portraitLabel = document.createElement('span');
  portraitLabel.className = 'sprite-cell__label sprite-cell__label--portrait';
  portraitLabel.textContent = 'RETRATO';

  portraitStage.appendChild(portraitImg);
  portraitCell.append(portraitStage, portraitLabel);
  cells.appendChild(portraitCell);

  // 5 state cells
  manifest.states.forEach((stateName: SpriteStateName) => {
    const stateFrame = fighter.states[stateName];
    const cell = document.createElement('div');
    cell.className = 'sprite-cell';

    const stage = document.createElement('div');
    stage.className = 'sprite-cell__stage';

    const frameDiv = document.createElement('div');
    frameDiv.className = 'sprite-cell__frame';
    frameDiv.style.backgroundImage = `url("${fighter.spritesheet}")`;
    frameDiv.setAttribute('role', 'img');
    frameDiv.setAttribute('aria-label', `${fighter.name} — ${stateName}`);
    frameDiv.title = `${fighter.name} (${stateName}) • origem ${stateFrame.sourceBBox.width}×${stateFrame.sourceBBox.height}px`;

    frameElements.push({
      el: frameDiv,
      stateIndex: stateFrame.index,
      sheetW: fighter.sheetWidth,
      sheetH: fighter.sheetHeight,
    });

    const label = document.createElement('span');
    label.className = 'sprite-cell__label';
    label.textContent = stateName;

    stage.appendChild(frameDiv);
    cell.append(stage, label);
    cells.appendChild(cell);
  });

  row.append(head, cells);
  return row;
}
