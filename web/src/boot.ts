import { getJSON } from './model/api.ts';
import { buildDirs } from './model/files.ts';
import { cache } from './model/source.ts';
import { measure, repaintMarks, show } from './reader/code.ts';
import { drawHeader } from './reader/header.ts';
import { followOutline } from './reader/outline.ts';
import { route } from './router.ts';
import { drawTree, revealInTree } from './sidebar/tree.ts';
import { app, view } from './state.ts';
import type { Boot } from './types.ts';
import { $ } from './ui/dom.ts';

export async function boot() {
  const b = await getJSON<Boot>('boot', {});
  Object.assign(app, { head: b.head, files: b.files, bytecodes: b.bytecodes, set: new Set(b.files), lower: b.files.map(f => f.toLowerCase()) });
  buildDirs();
  $('head').textContent = 'v8 @ ' + b.head.slice(0, 12);
  if (view.file) {
    drawHeader(view.file);
    followOutline();
    revealInTree(view.file.path);
  } else if (app.at) revealInTree(app.at);
  else drawTree();
  setTimeout(() => document.documentElement.classList.add('lively'), 300);
}

export let booted: Promise<void>;

export function start() {
  addEventListener('focus', async () => {
    const head = await fetch('/api/head').then(r => r.text()).catch(() => app.head);
    if (!app.head || head === app.head) return;
    cache.clear();
    await boot();
    view.file = null;
    route({ top: scrollY });
  });
  booted = boot();
  route(history.state);
  document.fonts.load('14px "Geist Mono"').then(() => {
    const old = view.char;
    measure();
    if (view.file && Math.abs(old - view.char) > .001) { const { range } = view; show(view.file, scrollY); view.range = range; repaintMarks(); }
  });
}
