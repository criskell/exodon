import type { Lesson } from '../data/cpp.ts';
import { getJSON } from '../model/api.ts';
import { load } from '../model/source.ts';
import { reading, view } from '../state.ts';
import type { Commit, Def, Named, Spot } from '../types.ts';
import { $, baseName, closest, escapeHTML, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { CommitCard, commitAt } from './blame.tsx';
import { openCalls } from './calls.tsx';
import { code, columns, extent, HEAD, LINE, lineText, locate, pointAt, repaintMarks, snippet } from './code.ts';
import { columnOf, follow } from './follow.ts';
import { LessonCard, lessonAt, lessonOf, teaches } from './lesson.tsx';
import { openLineage, openRefs, refsOf } from './refs.tsx';

const WHY: Record<NonNullable<Def['why']>, [label: string, title: string]> = {
  uncompiled: ['fora de todo build', 'Nenhum dos builds compila este arquivo, então não há resposta do compilador aqui: o destino foi achado pelo nome.'],
  inactive: ['#if desligado', 'Esta linha está num #if desligado em todos os builds, então não há resposta do compilador aqui: o destino foi achado pelo nome.'],
};

type Rect = { left: number; top: number; bottom: number };

export let hoverTimer = 0,
  leaveTimer = 0,
  hoverAt = '';
export const card = $('card');
let pinned = false;
export function hideCard() {
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  hoverAt = '';
  pinned = false;
  card.hidden = true;
  card.classList.remove('pinned');
}
export function leaveCard() {
  if (pinned) return;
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
export function hover(key: string, show?: () => void) {
  if (pinned) return;
  if (key === hoverAt) return clearTimeout(leaveTimer);
  if (!key) {
    if (hoverAt) {
      hoverAt = '';
      leaveCard();
    }
    return;
  }
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  hoverAt = key;
  if (show) hoverTimer = window.setTimeout(show, 260);
}

export const inExcerpt = (el: EventTarget | null) => {
  const token = closest(el instanceof Element ? el : null, '#page figure i:is(.t6, .t7, .t8, .t9)'),
    figure = token?.closest<HTMLElement>('figure'),
    pre = token?.closest('pre');
  if (!token || !figure || !pre || !/^\w+$/.test(token.textContent ?? '')) return null;
  const path = figure.dataset.path!,
    line = figure.dataset.line!;
  const r = document.createRange();
  r.setStart(pre, 0);
  r.setEndBefore(token);
  const before = r.toString();
  const at: Named = { name: token.textContent!, line: +line + before.split('\n').length - 1, qual: /(\w+)(?:<[^<>]*>)?::$/.exec(before)?.[1] || '' };
  return { token, path, at };
};

export async function showCard(at: Named, key: string, from: string, r: Rect) {
  const refs = refsOf(at, from);
  const defs = await getJSON<Def[]>('def', { name: at.name, qual: at.qual, path: from, line: at.line, ...columnOf(at) }).catch((): Def[] => []);
  const d = defs.find(d => d.path !== from || d.line !== at.line);
  if (!d || hoverAt !== key) return;
  const [file, uses] = await Promise.all([load(d.path), refs]);
  if (hoverAt !== key) return;
  const others = defs.filter(x => x !== d && (x.path !== from || x.line !== at.line));
  card.className = '';
  const guess = (x: Def) => (x.why ? `<span class="why why-${x.why}" title="${WHY[x.why][1]}">${WHY[x.why][0]}</span>` : '');
  card.innerHTML = `<pre>${snippet(file, d.line, extent(file, d.line, d.end)[1], 12)}</pre>${others.length ? `<p class="others">${others.every(x => x.exact) ? 'Também chamado neste build:' : 'Também pode ser'} ${others.map(x => `<a href="${urlOf(x.path, x.line)}">${escapeHTML(x.scope.split('::').pop() || baseName(x.path))}</a>${guess(x)}`).join('')}</p>` : ''}<p>${d.tq ? `<a href="${urlOf(...d.tq)}">${escapeHTML(d.tq[0])}:${d.tq[1]}</a>` : `<a href="${urlOf(d.path, d.line)}">${escapeHTML(d.path)}</a>`}${guess(d)}${d.tq ? `<a class="card-tq" href="${urlOf(d.path, d.line)}" title="${escapeHTML(d.path)}:${d.line}">ver C++ gerado</a>` : ''}${/^(class|struct)$/.test(d.kind) ? '<a href="#" class="card-lineage">Hierarquia</a>' : ''}${/function|method/.test(d.kind) ? '<a href="#" class="card-calls">Chamadas</a>' : ''}${uses ? `<a href="#" class="card-refs">${uses.total.toLocaleString('pt-BR')} ${uses.total === 1 ? 'uso' : 'usos'}</a>` : `<a href="${symbolURL(at.name, { qual: at.qual, path: from, line: at.line })}">Ver usos</a>`}</p>`;
  card.querySelector('.card-calls')?.addEventListener('click', e => {
    e.preventDefault();
    hideCard();
    openCalls(at, from);
  });
  card.querySelector('.card-lineage')?.addEventListener('click', e => {
    e.preventDefault();
    hideCard();
    openLineage(at, from);
  });
  card.querySelector('.card-refs')?.addEventListener('click', e => {
    e.preventDefault();
    hideCard();
    openRefs(at, from, uses);
  });
  placeCard(r);
}

function placeCard(r: Rect) {
  card.hidden = false;
  card.style.left = `${Math.max(12, Math.min(r.left - 16, innerWidth - card.offsetWidth - 12))}px`;
  card.style.top = `${r.bottom + 4 + card.offsetHeight < innerHeight ? r.bottom + 4 : Math.max(HEAD, r.top - card.offsetHeight - 4)}px`;
}

function showCommit(commit: Commit, key: string, r: Rect) {
  if (hoverAt !== key) return;
  card.className = 'committed';
  card.replaceChildren(<CommitCard commit={commit} />);
  placeCard({ left: r.left + 16, top: r.top, bottom: r.bottom });
}

export function showNode(node: Node, key: string, r: Rect, cls: string) {
  if (hoverAt !== key) return;
  card.className = cls;
  card.replaceChildren(node);
  placeCard(r);
}

export function pinLesson(lesson: Lesson, line: number, col: number) {
  hideCard();
  hoverAt = `pin:${line}:${col}`;
  showLesson(lesson, hoverAt, columnRect(line, col));
  pinned = true;
  card.classList.add('pinned');
}

function showLesson(lesson: Lesson, key: string, r: Rect) {
  if (hoverAt !== key) return;
  card.className = 'teaching';
  card.replaceChildren(<LessonCard lesson={lesson} />);
  placeCard(r);
}

const columnRect = (line: number, col: number): Rect => {
  const r = code.getBoundingClientRect(),
    y = r.top + (line - 1) * LINE;
  return { left: r.left + view.gutter + columns(lineText(reading(), line), col) * view.char - code.scrollLeft, top: y, bottom: y + LINE };
};

const lessonInExcerpt = (el: EventTarget | null) => {
  const token = closest(el instanceof Element ? el : null, '#page figure i:is(.t1, .t5)'),
    path = token?.closest<HTMLElement>('figure')?.dataset.path;
  if (!token || !path || !teaches(path)) return null;
  const lesson = lessonOf(path, (token.textContent ?? '').replace(/\s+/g, ''));
  return lesson ? { token, path, lesson } : null;
};

export function listenForCards() {
  document.addEventListener('pointerdown', e => {
    if (pinned && !card.contains(e.target as Node)) hideCard();
  });
  card.addEventListener('pointerenter', () => clearTimeout(leaveTimer));
  card.addEventListener('pointerleave', leaveCard);
  code.addEventListener(
    'pointermove',
    e => {
      if (view.selecting) return;
      const at = locate(e);
      setLink(at);
      const row = closest<HTMLElement>(e.target instanceof Element ? e.target : null, '.blame i[data-l]'),
        path = view.file?.path;
      const commit = row && path ? commitAt(path, +row.dataset.l!) : undefined;
      if (row && commit) {
        const key = `blame:${commit.hash}:${row.dataset.l}`;
        return hover(key, () => showCommit(commit, key, row.getBoundingClientRect()));
      }
      const p = pointAt(e),
        taught = p && lessonAt(p.file, p.line, p.s, p.i);
      if (p && taught) {
        const key = `lesson:${p.line}:${taught.col}`;
        return hover(key, () => showLesson(taught.lesson, key, columnRect(p.line, taught.col)));
      }
      const named = at?.link && at.name !== undefined ? { ...at, name: at.name } : undefined,
        from = view.file?.path;
      if (named && from) {
        const key = `${named.line}:${named.col}`;
        return hover(key, () => showCard(named, key, from, columnRect(named.line, named.col ?? 0)));
      }
      hover('');
    },
    { passive: true },
  );
  code.addEventListener('pointerleave', () => {
    setLink(null);
    hover('');
  });
  $('page').addEventListener('click', e => {
    const x = getSelection()?.isCollapsed !== false && inExcerpt(e.target);
    if (x) follow(x.at, x.path, e.ctrlKey || e.metaKey);
  });
  $('page').addEventListener('pointerover', e => {
    const x = inExcerpt(e.target);
    if (x) {
      const key = `${x.path}:${x.at.line}:${x.at.name}`;
      return hover(key, () => showCard(x.at, key, x.path, x.token.getBoundingClientRect()));
    }
    const y = lessonInExcerpt(e.target);
    if (!y) return hover('');
    const key = `lesson:${y.path}:${y.token.textContent}:${y.token.getBoundingClientRect().top}`;
    hover(key, () => showLesson(y.lesson, key, y.token.getBoundingClientRect()));
  });
}
