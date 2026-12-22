import { inner } from '../project.ts';
import { ESSENTIALS } from '../data/essentials.ts';
import { drawListing, listing } from '../pages/folder.tsx';
import { drawTree, opened } from '../sidebar/tree.ts';
import { byName, repo } from '../state.ts';
import type { Family, Hits } from '../types.ts';
import { baseName, dirName } from '../ui/dom.ts';
import { getJSON } from './api.ts';
import { HOUSEKEEPING, stemOf } from './files.ts';

export const essentials = new Map<string, { dir: string; name: string; what: string; i: number }>(
  Object.entries(ESSENTIALS).flatMap(([dir, list]) => list.map(([name, what], i) => [`${dir}/${name}`, { dir, name, what, i }])),
);
export const essentialsOf = (dir: string) => (ESSENTIALS[dir] ?? []).map(([name, what]) => ({ path: `${dir}/${name}`, name, what })).filter(x => repo.set.has(x.path));
export const ARCH = /^(arm|arm64|ia32|x64|riscv|loong64|mips64|ppc|s390)$/;
export const late = (path: string) => !byName() && ARCH.test(baseName(path));

export const weights = new Map<string, number>(),
  weighing = new Map<string, Promise<void>>();
export async function gather(names: string[], ask: (start: string) => Promise<Hits>, keep: (hits: Hits) => void) {
  const r = await ask('');
  if (r.total <= r.shown) return keep(r);
  const split = async (prefix: string, list: string[]): Promise<void> => {
    let size = prefix.length;
    while (list[0].length > size && list.every(name => name[size] === list[0][size])) size++;
    const next = Map.groupBy(list, name => name.slice(0, size + 1));
    await Promise.all(
      [...next].map(async ([start, group]) => {
        const r = await ask(start);
        return r.total <= r.shown || start.length > 24 || group.every(name => name === start) ? keep(r) : split(start, group);
      }),
    );
  };
  await split('', names);
}
export function weigh(dir: string): Promise<void> {
  const known = weighing.get(dir);
  if (known) return known;
  const files = repo.dirs?.get(dir)?.files;
  if (!files || !/^v8\/(src|include)(\/|$)/.test(dir)) return Promise.resolve();
  const names = files.map(baseName),
    uses = new Map<string, number>(),
    bodies = new Map<string, number>();
  const add = (map: Map<string, number>, path: string, n: number) => map.set(stemOf(path), (map.get(stemOf(path)) || 0) + n);
  const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const work = Promise.all([
    gather(
      names,
      start => getJSON<Hits>('search', { q: `#include "${plain(`${inner(dir)}/${start}`)}[^/"]*"`, re: true, case: true, path: 'v8' }),
      r => {
        for (const f of r.files) for (const h of f.hits) add(uses, `v8/${/"([^"]+)"/.exec(h[3])?.[1] || ''}`, 1);
      },
    ),
    gather(
      names,
      start => getJSON<Hits>('search', { q: '^\\}', re: true, path: `${dir}/${start}` }),
      r => {
        for (const f of r.files) if (dirName(f.path) === `${dir}/`) add(bodies, f.path, f.hits.length);
      },
    ),
  ])
    .then(() => {
      for (const path of files) {
        const stem = stemOf(path);
        weights.set(path, HOUSEKEEPING.test(baseName(path)) ? -1 : Math.log2(1 + (uses.get(stem) || 0)) + Math.log2(1 + (bodies.get(stem) || 0)));
      }
      if (byName()) return;
      if (opened.has(dir)) drawTree();
      if (listing.peek() === dir) drawListing();
    })
    .catch(() => {
      weighing.delete(dir);
    });
  weighing.set(dir, work);
  return work;
}
export const soon = (work: Promise<unknown>, ms: number) => Promise.race([work.then(() => true), new Promise<boolean>(done => setTimeout(done, ms, false))]);
export const weightOf = (path: string) => {
  const e = essentials.get(path);
  return e ? 100 - e.i : (weights.get(path) ?? 0);
};
export function inOrder(families: Family[]): Family[] {
  if (byName())
    return families
      .map(x => [stemOf(x.path).toLowerCase(), x] as const)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(x => x[1]);
  const top = new Map<Family, number>(families.map(x => [x, Math.max(...x.files.map(f => weightOf(f[1])))]));
  return families.map((x, i) => ({ ...x, essential: top.get(x)! > 50, rank: top.get(x)!, i })).sort((a, b) => (a.rank === undefined || b.rank === undefined ? 0 : b.rank - a.rank || a.i! - b.i!));
}
