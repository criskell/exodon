import { drawMap } from '../reader/map.ts';
import { drawSide } from '../sidebar/rail.ts';
import { markTiers } from '../sidebar/tree.ts';
import { app, view } from '../state.ts';
import { $, baseName } from './dom.ts';
import { count } from './format.ts';
import { icon, placeIcon } from './icons.tsx';

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export let moving: ViewTransition | undefined;
export function swap(change: () => unknown, motion = app.motion || 'go'): Promise<unknown> {
  const root = document.documentElement;
  app.motion = '';
  if (!app.shown || calm.matches || document.hidden || !document.startViewTransition) {
    app.shown = true;
    return Promise.resolve(change());
  }
  root.dataset.motion = motion;
  const mine = moving = document.startViewTransition(async () => { await change(); });
  mine.ready.catch(() => {});
  mine.finished.catch(() => {}).then(() => { if (moving === mine) delete root.dataset.motion; });
  return mine.updateCallbackDone;
}

export function page(html: string | Node, title?: string, top?: number, trail = title ? '<a href="/">v8</a>' : `${count(app.files.length, 'arquivo', 'arquivos')} na revisão ${app.head.slice(0, 12)}`) {
  $('file').hidden = $('find').hidden = true;
  view.file = null;
  app.listing = '';
  $('map').hidden = true;
  $('crumbs').innerHTML = trail;
  markTiers('');
  $('variants').innerHTML = $('tools').innerHTML = '';
  $('name').textContent = title ? baseName(title) : 'exodon';
  $('place').innerHTML = !title ? '' : /^\/search/.test(location.pathname) ? icon('lens') : location.pathname === '/bytecodes' ? icon('bytes') : /^\/symbol/.test(location.pathname) ? icon('cube') : placeIcon(title);
  drawSide();
  $('page').hidden = false;
  if (typeof html === 'string') $('page').innerHTML = html;
  else $('page').replaceChildren(html);
  document.title = title ? `${title} · exodon` : 'exodon';
  scrollTo(0, top || 0);
  drawProgress();
}

export function drawProgress() {
  const room = document.documentElement.scrollHeight - innerHeight, at = room > 0 ? Math.min(1, scrollY / room) : 0;
  $('read').style.transform = `scaleX(${at})`;
  $('percent').textContent = room > 0 && view.file ? `${Math.round(at * 100)}% de ${count(view.file.lines.length, 'linha', 'linhas')}` : '';
  drawMap();
}
