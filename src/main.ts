import './styles/base.css';
import './styles/sprite-check.css';
import './styles/game.css';
import './styles/online.css';
import { mountGameTest } from './screens/game-test';
import { mountHomeShell } from './screens/home-shell';
import { mountOnlineScreen } from './screens/online';
import { mountSpriteCheck } from './screens/sprite-check';

const appRoot = document.querySelector<HTMLElement>('#app');

if (!appRoot) {
  throw new Error('Root container #app not found.');
}

let unmountCurrentScreen: (() => void) | null = null;

function renderRoute(pathname: string): void {
  if (unmountCurrentScreen) {
    unmountCurrentScreen();
    unmountCurrentScreen = null;
  }

  const normalized = pathname.replace(/\/+$/, '') || '/';

  if (normalized === '/sprite-check') {
    document.title = 'Sprite Check — Super Vibe Coder';
    unmountCurrentScreen = mountSpriteCheck(appRoot!, navigate);
    return;
  }

  if (normalized === '/game-test') {
    document.title = 'Combate Local & CPU — Super Vibe Coder';
    unmountCurrentScreen = mountGameTest(appRoot!, navigate);
    return;
  }

  if (normalized === '/online') {
    document.title = 'Multiplayer Online / LAN — Super Vibe Coder';
    unmountCurrentScreen = mountOnlineScreen(appRoot!, navigate);
    return;
  }

  document.title = 'Super Vibe Coder — Fantasy Smash Arena';
  unmountCurrentScreen = mountHomeShell(appRoot!, navigate);
}

function navigate(path: string): void {
  if (window.location.pathname !== path) {
    window.history.pushState({}, '', path);
  }
  renderRoute(path);
}

window.addEventListener('popstate', () => {
  renderRoute(window.location.pathname);
});

renderRoute(window.location.pathname);
