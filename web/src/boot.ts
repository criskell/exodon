import { getJSON } from './model/api.ts';
import { buildDirs } from './model/files.ts';
import { cache } from './model/source.ts';
import { measure, repaintMarks, show } from './reader/code.ts';
import { drawHeader } from './reader/Header.tsx';
import { followOutline } from './reader/outline.ts';
import { route } from './router.tsx';
import { drawTree, revealInTree } from './sidebar/tree.ts';
import { at, head, repo, view } from './state.ts';
import { headToken, priorOf, under } from './project.ts';
import type { BootProject } from './types.ts';

export async function boot() {
  const projects = await getJSON<BootProject[]>('boot', {});
  const files = projects.flatMap(p => p.files.map(f => under(p.name, f)));
  repo.files = files;
  repo.set = new Set(files);
  repo.lower = files.map(f => f.toLowerCase());
  repo.prior = Float32Array.from(repo.lower, priorOf);
  repo.heads = Object.fromEntries(projects.map(p => [p.name, p.head]));
  for (const p of projects) repo.entries[p.name] = p.entries;
  head.value = headToken(repo.heads);
  buildDirs();
  if (view.file) {
    drawHeader(view.file);
    followOutline();
    revealInTree(view.file.path);
  } else if (at.peek()) revealInTree(at.peek());
  else drawTree();
  setTimeout(() => document.documentElement.classList.add('lively'), 300);
}

export let booted: Promise<void>;

export function launch() {
  addEventListener('focus', async () => {
    const now = await getJSON<Record<string, string>>('head', {})
      .then(headToken)
      .catch(() => head.peek());
    if (!head.peek() || now === head.peek()) return;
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
    if (view.file && Math.abs(old - view.char) > 0.001) {
      const { range } = view;
      show(view.file, scrollY);
      view.range = range;
      repaintMarks();
    }
  });
}
