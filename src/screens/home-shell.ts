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
      <p class="home-shell__eyebrow">4 Arenas • 16 Lutadores • Projéteis &amp; IA de CPU</p>
      <h1 id="game-title" class="home-shell__title">Super Vibe Coder</h1>
      <p class="home-shell__subtitle">Fantasy Smash Arena</p>

      <div class="home-shell__stats" role="list">
        <div class="home-shell__stat" role="listitem">
          <span class="home-shell__stat-value">${manifest.fighters.length}</span>
          <span class="home-shell__stat-label">Lutadores Jogáveis</span>
        </div>
        <div class="home-shell__stat" role="listitem">
          <span class="home-shell__stat-value">4</span>
          <span class="home-shell__stat-label">Arenas Dark Fantasy</span>
        </div>
        <div class="home-shell__stat" role="listitem">
          <span class="home-shell__stat-value">${totalPoses}</span>
          <span class="home-shell__stat-label">Poses Keyframe</span>
        </div>
      </div>

      <p class="home-shell__note">
        Engine determinística a 60 Hz com 4 arenas (Bastilha Flutuante, Ponte do Abismo, Santuário das Ruínas e Forja Vulcânica),
        16 lutadores com especiais únicos, projéteis com mira direcional e reflexão, e IA de CPU em <code>/game-test</code>.
      </p>

      <div class="home-shell__cta-row">
        <button type="button" class="arcade-btn" data-action="open-game-test">
          Combate Local / CPU (/game-test)
        </button>
        <button type="button" class="arcade-btn arcade-btn--ghost" data-action="open-online">
          Multiplayer Online / LAN (/online)
        </button>
      </div>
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
  const gameTestBtn = section.querySelector<HTMLButtonElement>(
    '[data-action="open-game-test"]'
  );
  const onlineBtn = section.querySelector<HTMLButtonElement>(
    '[data-action="open-online"]'
  );
  const handleOpenSpriteCheck = (): void => {
    navigate('/sprite-check');
  };
  const handleOpenGameTest = (): void => {
    navigate('/game-test');
  };
  const handleOpenOnline = (): void => {
    navigate('/online');
  };

  spriteCheckBtn?.addEventListener('click', handleOpenSpriteCheck);
  gameTestBtn?.addEventListener('click', handleOpenGameTest);
  onlineBtn?.addEventListener('click', handleOpenOnline);

  return () => {
    spriteCheckBtn?.removeEventListener('click', handleOpenSpriteCheck);
    gameTestBtn?.removeEventListener('click', handleOpenGameTest);
    onlineBtn?.removeEventListener('click', handleOpenOnline);
  };
}
