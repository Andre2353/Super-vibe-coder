import manifestJson from '../data/sprites-manifest.json';
import type { SpritesManifest } from '../types/manifest';

const manifest = manifestJson as SpritesManifest;

export function mountHomeShell(
  container: HTMLElement,
  navigate: (path: string) => void
): () => void {
  const totalPoses = manifest.fighters.length * manifest.states.length;

  const section = document.createElement('main');
  section.className = 'home-shell';
  section.innerHTML = `
    <section class="home-shell__center" aria-labelledby="game-title">
      <p class="home-shell__eyebrow">Fase 1 — Fundação &amp; Pipeline de Sprites</p>
      <h1 id="game-title" class="home-shell__title">Super Vibe Coder</h1>
      <p class="home-shell__subtitle">Fantasy Smash Arena</p>

      <div class="home-shell__stats" role="list">
        <div class="home-shell__stat" role="listitem">
          <span class="home-shell__stat-value">${manifest.fighters.length}</span>
          <span class="home-shell__stat-label">Lutadores Extraídos</span>
        </div>
        <div class="home-shell__stat" role="listitem">
          <span class="home-shell__stat-value">${totalPoses}</span>
          <span class="home-shell__stat-label">Poses Keyframe</span>
        </div>
        <div class="home-shell__stat" role="listitem">
          <span class="home-shell__stat-value">${manifest.frameWidth}×${manifest.frameHeight}</span>
          <span class="home-shell__stat-label">Frame Normalizado</span>
        </div>
      </div>

      <p class="home-shell__note">
        Arquitetura Web Nativa (HTML5, CSS3, TypeScript, Vite &amp; Canvas 2D).
        O menu principal completo e a engine de combate 60 Hz serão construídos nas próximas fases após a validação visual dos sprites.
      </p>
    </section>

    <footer class="home-shell__footer">
      <span>Manifest v${manifest.version} • Fonte: ${manifest.source}</span>
      <button type="button" class="arcade-btn arcade-btn--ghost" data-action="open-sprite-check">
        Dev: /sprite-check
      </button>
    </footer>
  `;

  container.replaceChildren(section);

  const spriteCheckBtn = section.querySelector<HTMLButtonElement>(
    '[data-action="open-sprite-check"]'
  );
  const handleOpenSpriteCheck = (): void => {
    navigate('/sprite-check');
  };

  spriteCheckBtn?.addEventListener('click', handleOpenSpriteCheck);

  return () => {
    spriteCheckBtn?.removeEventListener('click', handleOpenSpriteCheck);
  };
}
