import { isCompilerName, lessonFor } from '../data/cpp.ts';
import { lessonAt } from './lesson.tsx';
import { getJSON } from '../model/api.ts';
import { go, remember, route } from '../router.tsx';
import { reading, repo, view } from '../state.ts';
import type { Def, Named, Spot } from '../types.ts';
import { closest, dirName, urlOf } from '../ui/dom.ts';
import { symbolURL } from '../ui/format.ts';
import { hideCard, pinLesson } from './card.tsx';
import { code, locate, pointAt, repaintMarks } from './code.ts';
import { openRefs } from './refs.tsx';

export const columnOf = (at: Spot) => (at.col === undefined ? {} : { col: at.col });
export async function follow(at: Named, from: string, apart: boolean) {
  let target: string;
  if (at.include) {
    const path = [at.name, `include/${at.name}`, dirName(from) + at.name, `src/${at.name}`, `third_party/libc++/src/include/${at.name}`].find(p => repo.set.has(p));
    if (!path) return;
    target = urlOf(path);
  } else {
    const where = { qual: at.qual, path: from, line: at.line };
    const defs = await getJSON<Def[]>('def', { name: at.name, ...where, ...columnOf(at) }).catch((): Def[] => []);
    const here = defs.find(d => d.path === from && d.line === at.line);
    const there = defs.find(d => d !== here),
      compiler = lessonFor(at.name);
    if (!defs.length && compiler && view.file?.path === from) return pinLesson(compiler, at.line, at.col ?? 0);
    target = there && (!here || (here.decl && !there.decl)) ? (there.tq ? urlOf(...there.tq) : urlOf(there.path, there.line)) : symbolURL(at.name, where);
  }
  if (apart) {
    open(target, '_blank');
    return;
  }
  remember();
  history.pushState(null, '', target);
  await route();
  if (!view.file || at.include) return;
  view.word = at.name;
  repaintMarks();
}

export let press: { x: number; y: number } | null = null;

export function listenForLinks() {
  code.addEventListener('pointerdown', e => {
    if (e.button || closest(e, '.blame')) return;
    view.all = false;
    press = { x: e.clientX, y: e.clientY };
    view.selecting = true;
    hideCard();
  });
  code.addEventListener('mousedown', e => {
    if (e.button === 1) e.preventDefault();
  });
  code.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    const at = locate(e);
    if (!at?.link || at.name === undefined) return;
    e.preventDefault();
    hideCard();
    openRefs({ ...at, name: at.name }, reading().path);
  });
  addEventListener('pointerup', e => {
    view.selecting = false;
    if (!press) return;
    const moved = Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) > 4;
    press = null;
    if (moved || !(e.target instanceof Node) || !code.contains(e.target) || closest(e, 'a') || getSelection()?.isCollapsed === false) return;
    const at = locate(e);
    if (!at) return;
    if (at.gutter) {
      const start = e.shiftKey && view.range ? view.range[0] : at.line;
      return go(reading().path, Math.min(start, at.line), { end: Math.max(start, at.line), top: scrollY });
    }
    if (e.shiftKey && at.link && at.name !== undefined) return openRefs({ ...at, name: at.name }, reading().path);
    const p = !at.include ? pointAt(e) : null,
      taught = p && lessonAt(p.file, p.line, p.s, p.i);
    if (p && taught && isCompilerName(p.s.slice(taught.col, taught.col + taught.len))) return pinLesson(taught.lesson, p.line, taught.col);
    if ((at.link || at.include) && at.name !== undefined) return follow({ ...at, name: at.name }, reading().path, e.ctrlKey || e.metaKey);
    view.word = at.name || '';
    repaintMarks();
  });
}
