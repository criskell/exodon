import { getJSON } from '../model/api.ts';
import { load } from '../model/source.ts';
import { HEAD, LINE, code, columns, extent, lineText, locate, repaintMarks, snippet } from './code.ts';
import { columnOf, follow } from './follow.ts';
import { reading, view } from '../state.ts';
import type { Def, Named, Spot } from '../types.ts';
import { $, baseName, closest, escapeHTML, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';

type Rect = { left: number; top: number; bottom: number };

export let hoverTimer = 0, leaveTimer = 0, hoverAt = '';
export const card = $('card');
export function hideCard() {
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  hoverAt = '';
  card.hidden = true;
}
export function leaveCard() {
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  leaveTimer = window.setTimeout(hideCard, 160);
}
export function setLink(at: Spot | null) {
  const next = (at?.link || at?.include) && at.name !== undefined ? { ...at, name: at.name } : null;
  if (view.link?.line === next?.line && view.link?.col === next?.col) return;
  view.link = next;
  code.classList.toggle('linking', !!next);
  repaintMarks();
}
export function hover(key: string, at?: Named, from?: string, rect?: () => Rect) {
  if (key === hoverAt) return clearTimeout(leaveTimer);
  if (!key) {
    if (hoverAt) { hoverAt = ''; leaveCard(); }
    return;
  }
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  hoverAt = key;
  if (at && from && rect) hoverTimer = window.setTimeout(() => showCard(at, key, from, rect()), 260);
}

export const inExcerpt = (el: EventTarget | null) => {
  const token = closest(el instanceof Element ? el : null, '#page figure i:is(.t6, .t7, .t8, .t9)'), figure = token?.closest<HTMLElement>('figure'), pre = token?.closest('pre');
  if (!token || !figure || !pre || !/^\w+$/.test(token.textContent ?? '')) return null;
  const path = figure.dataset.path!, line = figure.dataset.line!;
  const r = document.createRange();
  r.setStart(pre, 0);
  r.setEndBefore(token);
  const before = r.toString();
  const at: Named = { name: token.textContent!, line: +line + before.split('\n').length - 1, qual: /(\w+)(?:<[^<>]*>)?::$/.exec(before)?.[1] || '' };
  return { token, path, at };
};

export async function showCard(at: Named, key: string, from: string, r: Rect) {
  const defs = await getJSON<Def[]>('def', { name: at.name, qual: at.qual, path: from, line: at.line, ...columnOf(at) }).catch((): Def[] => []);
  const d = defs.find(d => d.path !== from || d.line !== at.line);
  if (!d || hoverAt !== key) return;
  const file = await load(d.path);
  if (hoverAt !== key) return;
  const others = defs.filter(x => x !== d && (x.path !== from || x.line !== at.line));
  card.innerHTML = `<pre>${snippet(file, d.line, extent(file, d.line, d.end)[1], 12)}</pre>${others.length ? `<p class="others">${others.every(x => x.exact) ? 'Também chamado neste build:' : 'Também pode ser'} ${others.map(x => `<a href="${urlOf(x.path, x.line)}">${escapeHTML(x.scope.split('::').pop() || baseName(x.path))}</a>`).join('')}</p>` : ''}<p><a href="${urlOf(d.path, d.line)}">${escapeHTML(d.path)}</a><a href="${symbolURL(at.name, { qual: at.qual, path: from, line: at.line })}">Ver usos</a></p>`;
  card.hidden = false;
  card.style.left = Math.max(12, Math.min(r.left - 16, innerWidth - card.offsetWidth - 12)) + 'px';
  card.style.top = (r.bottom + 4 + card.offsetHeight < innerHeight ? r.bottom + 4 : Math.max(HEAD, r.top - card.offsetHeight - 4)) + 'px';
}

export function listenForCards() {
  card.addEventListener('pointerenter', () => clearTimeout(leaveTimer));
  card.addEventListener('pointerleave', leaveCard);
  code.addEventListener('pointermove', e => {
    if (view.selecting) return;
    const at = locate(e);
    setLink(at);
    const named = at?.link && at.name !== undefined ? { ...at, name: at.name } : undefined;
    hover(named ? `${named.line}:${named.col}` : '', named, view.file?.path, () => {
      const r = code.getBoundingClientRect(), y = r.top + named!.line * LINE - LINE;
      return { left: r.left + view.gutter + columns(lineText(reading(), named!.line), named!.col ?? 0) * view.char - code.scrollLeft, top: y, bottom: y + LINE };
    });
  }, { passive: true });
  code.addEventListener('pointerleave', () => { setLink(null); hover(''); });
  $('page').addEventListener('click', e => {
    const x = getSelection()?.isCollapsed !== false && inExcerpt(e.target);
    if (x) follow(x.at, x.path, e.ctrlKey || e.metaKey);
  });
  $('page').addEventListener('pointerover', e => {
    const x = inExcerpt(e.target);
    hover(x ? `${x.path}:${x.at.line}:${x.at.name}` : '', x?.at, x?.path, () => x!.token.getBoundingClientRect());
  });
}
