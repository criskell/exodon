import { $ } from './ui/dom.ts';
import { moving, swap } from './ui/page.ts';

export const nameTheme = () => { $('theme').ariaLabel = $('theme').title = document.documentElement.dataset.theme === 'dark' ? 'Tema claro' : 'Tema escuro'; };

export function start() {
  $('theme').onclick = async () => {
    const root = document.documentElement, r = $('theme').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    await swap(() => { localStorage.look = root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; }, 'theme');
    if (root.dataset.motion === 'theme' && moving) moving.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
    nameTheme();
  };
  nameTheme();
}
