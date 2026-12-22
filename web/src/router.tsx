import { isProjectName } from './project.ts';
import { drawRev } from './reader/rev.tsx';
import { booted } from './boot.ts';
import { load } from './model/source.ts';
import { bytecodes } from './pages/bytecodes.tsx';
import { directory } from './pages/folder.tsx';
import { home, projectHome } from './pages/home.tsx';
import { lab } from './pages/run.tsx';
import { symbol } from './pages/symbol.tsx';
import { hideCard } from './reader/card.tsx';
import { code, repaintMarks, reveal, show } from './reader/code.ts';
import { drawHeader } from './reader/Header.tsx';
import { growMap } from './reader/map.ts';
import { drawOutline, followOutline } from './reader/outline.ts';
import { openSearch, results } from './search/search.tsx';
import { drawSide } from './sidebar/Rail.tsx';
import { revealInTree } from './sidebar/tree.ts';
import { begin, dirs, reading, sideOpen, stale, view } from './state.ts';
import type { SourceFile } from './types.ts';
import { $, baseName, closest, urlOf } from './ui/dom.ts';
import { drawProgress, motion, page, swap } from './ui/page.ts';

declare global {
  interface Window {
    early: { path: string; response: Promise<Response> } | null;
  }
}

export interface Going {
  replace?: boolean;
  top?: number;
  end?: number;
  response?: Promise<Response>;
  col?: number;
  rev?: string;
}

export interface Visited {
  top?: number;
}

export function remember() {
  history.replaceState({ ...history.state, top: scrollY }, '');
}

export async function go(path: string, line = 0, { replace = false, top, end, response, col, rev }: Going = {}): Promise<unknown> {
  hideCard();
  const visit = begin();
  if (!replace) remember();
  let file: SourceFile;
  try {
    rev = rev ?? (view.file?.path === path ? view.file.rev : undefined) ?? '';
    file = await load(path, response, rev || undefined);
  } catch {
    await booted;
    if (stale(visit)) return;
    if (dirs().has(path)) return directory(path, top);
    return page(
      <>
        <h1>Arquivo não encontrado</h1>
        <p>{rev ? `${path} não existe na revisão ${rev.slice(0, 11)}.` : `${path} não existe nesta revisão. Procure pelo nome no topo da página.`}</p>
      </>,
      'Não encontrado',
    );
  }
  if (stale(visit)) return;
  if (line) line = Math.min(line, file.lines.length);
  if (end) end = Math.min(end, file.lines.length);
  const url = urlOf(path) + (rev ? `?rev=${rev}` : '') + (line ? `#L${line}` : '') + (end && end !== line ? `-L${end}` : '');
  if (replace) history.replaceState(history.state, '', url);
  else history.pushState(null, '', url);
  const change = () => {
    if (stale(visit)) return;
    if (view.file !== file) {
      $('page').hidden = $('find').hidden = true;
      $('file').hidden = false;
      view.word = '';
      drawHeader(file);
      drawRev(file);
      show(file, top);
      growMap();
      $('outline-filter').value = '';
      drawOutline();
      document.title = `${baseName(path)} · exodon`;
      localStorage.recent = JSON.stringify([path, ...recent().filter(p => p !== path)].slice(0, 20));
      drawSide();
      revealInTree(path);
      drawProgress();
    } else if (top !== undefined) {
      scrollTo(0, top);
    }
    view.range = line ? [line, end || line] : null;
    if (line && top === undefined) reveal(line, col);
    repaintMarks();
    if (document.activeElement !== $('q') || !line) code.focus({ preventScroll: true });
  };
  return view.file === file ? change() : swap(change);
}
export const recent = (): string[] => JSON.parse(localStorage.recent || '[]');
export const goLine = (line: number) => go(reading().path, line);

export function visit(url: string) {
  remember();
  history.pushState(null, '', url);
  route();
}

export function route(state?: Visited | null): unknown {
  hideCard();
  if (innerWidth <= 900 && !document.activeElement?.matches('#q')) sideOpen.value = false;
  const path = decodeURIComponent(location.pathname).slice(1);
  const range = /^#L?(\d+)(?:-L?(\d+))?/.exec(location.hash);
  const top = state?.top,
    params = Object.fromEntries(new URLSearchParams(location.search));
  if (path !== 'search') {
    results.searching = false;
    $('q').value = '';
  }
  if (!path) return home(top);
  if (isProjectName(path)) return projectHome(path, top);
  if (path === 'search') return openSearch(params, top);
  if (path === 'bytecodes' || path === 'syscalls') return bytecodes(top);
  if (path === 'run' || path === 'lab') return lab(top);
  if (path.startsWith('symbol/')) return symbol(path.slice(7), params, top);
  if (path.endsWith('/')) return directory(path.slice(0, -1), top);
  const rev = params.rev && /^[0-9a-f]{7,40}$/i.test(params.rev) ? params.rev : '';
  const response = !rev && window.early?.path === path ? window.early.response : undefined;
  window.early = null;
  return go(path, range ? +range[1] : 0, { replace: true, top, end: range?.[2] ? +range[2] : 0, response, rev });
}
export let saveTimer = 0;

export const isPage = (path: string) => !path || isProjectName(path) || /^(search|bytecodes|syscalls|run|lab|symbol\/.*|.*\/)$/.test(path);

export function listenToNavigation() {
  addEventListener('popstate', e => {
    motion.next = 'back';
    route(e.state);
  });
  history.scrollRestoration = 'manual';
  addEventListener(
    'scroll',
    () => {
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(remember, 200);
      hideCard();
      followOutline();
      drawProgress();
    },
    { passive: true },
  );
  document.addEventListener('click', e => {
    const a = closest<HTMLAnchorElement>(e, 'a');
    if (!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== location.origin) return;
    e.preventDefault();
    $('q').blur();
    visit(a.href);
  });
  document.addEventListener('pointerover', e => {
    const a = closest<HTMLAnchorElement>(e, 'a[href^="/"]');
    const path = a && !a.target && decodeURIComponent(a.pathname).slice(1);
    if (path && !isPage(path)) load(path);
  });
}
