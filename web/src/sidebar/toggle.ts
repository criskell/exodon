import { drawSide } from './rail.ts';
import { tree } from './tree.ts';
import { $ } from '../ui/dom.ts';
import { calm } from '../ui/page.ts';

export const EASE = 'cubic-bezier(.2, .8, .2, 1)';
export function toggleSide() {
  const from = $('main').getBoundingClientRect().left;
  const shown = document.documentElement.classList.toggle('side');
  if (innerWidth > 900) localStorage.side = shown ? '1' : '0';
  if (shown && tree.active >= 0) tree.activate(tree.active, true);
  $('toggle').ariaPressed = String(shown);
  drawSide();
  if (calm.matches) return;
  const by = from - $('main').getBoundingClientRect().left;
  if (by) $('main').animate({ transform: [`translateX(${by}px)`, 'none'] }, { duration: 280, easing: EASE });
  if (shown) $('side').animate({ transform: ['translateX(-28px)', 'none'], opacity: [0, 1] }, { duration: 280, easing: EASE });
}

export function start() {
  $('toggle').onclick = toggleSide;
  $('shade').onclick = toggleSide;
}
