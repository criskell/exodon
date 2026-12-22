import { project } from '../project.ts';
import { listing } from '../pages/folder.tsx';
import { entitle, markPlace } from '../reader/Header.tsx';
import { drawMap } from '../reader/map.ts';
import { drawSide } from '../sidebar/Rail.tsx';
import { markTiers } from '../sidebar/tree.ts';
import { head, progress, repo, view } from '../state.ts';
import { $, baseName } from './dom.ts';
import { count } from './format.ts';
import { icon, placeIcon } from './icons.tsx';
import { raw } from './jsx-runtime.ts';

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export let moving: ViewTransition | undefined;
export function swap(change: () => unknown, kind = motion.next || 'go'): Promise<unknown> {
  const root = document.documentElement;
  motion.next = '';
  if (!motion.shown || calm.matches || document.hidden || !document.startViewTransition) {
    motion.shown = true;
    return Promise.resolve(change());
  }
  root.dataset.motion = kind;
  const mine = (moving = document.startViewTransition(async () => {
    await change();
  }));
  mine.ready.catch(() => {});
  mine.finished
    .catch(() => {})
    .then(() => {
      if (moving === mine) delete root.dataset.motion;
    });
  return mine.updateCallbackDone;
}

export const motion = { next: '', shown: false };

const pageIcon = (title: string) =>
  location.pathname.startsWith('/search')
    ? icon('lens')
    : location.pathname === `/${project.indexPage}`
      ? icon('bytes')
      : location.pathname === '/run'
        ? icon('play')
        : location.pathname.startsWith('/symbol')
          ? icon('cube')
          : placeIcon(title);

export function page(
  body: Node,
  name?: string,
  top?: number,
  trail: string = name ? `<a href="/">${project.name}</a>` : `${count(repo.files.length, 'arquivo', 'arquivos')} na revisão ${head.peek().slice(0, 12)}`,
) {
  $('file').hidden = $('find').hidden = true;
  view.file = null;
  listing.value = '';
  $('map').hidden = true;
  markTiers('');
  entitle({ icon: name ? pageIcon(name) : '', name: name ? baseName(name) : 'exodon', trail: raw(trail) });
  markPlace();
  drawSide();
  $('page').hidden = false;
  $('page').replaceChildren(body);
  document.title = name ? `${name} · exodon` : 'exodon';
  scrollTo(0, top || 0);
  drawProgress();
}

export function drawProgress() {
  const room = document.documentElement.scrollHeight - innerHeight,
    at = room > 0 ? Math.min(1, scrollY / room) : 0;
  $('read').style.transform = `scaleX(${at})`;
  progress.value = room > 0 && view.file ? `${Math.round(at * 100)}% de ${count(view.file.lines.length, 'linha', 'linhas')}` : '';
  drawMap();
}
