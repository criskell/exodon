import { ESSENTIALS } from '../data/essentials.ts';
import { KNOWN_AS } from '../data/stages.ts';
import { results, runSearch } from '../search/search.tsx';
import { repo } from '../state.ts';
import { $, baseName, dirName } from '../ui/dom.ts';
import { stemOf } from './files.ts';
import { essentials, soon, weigh, weights } from './relevance.ts';

export function scoreFile(q: string, i: number) {
  const path = repo.files[i],
    low = repo.lower[i];
  if (q.length > low.length) return -1;
  const at = low.lastIndexOf(q),
    base = low.lastIndexOf('/') + 1;
  let n = -path.length / 4 + (/^(v8\/(src|include)|linux\/(kernel|mm|fs|include\/linux|net|block|arch\/x86))\//.test(low) ? 60 : 0) - (/^(v8\/test|linux\/tools\/testing)\//.test(low) ? 60 : 0);
  if (/(^|[/_.-])(arm|arm64|ia32|riscv|riscv32|riscv64|loong64|mips64|ppc|s390)([/_.-]|$)/.test(low)) n -= 30;
  if (at >= 0) return n + 400 + (at === base ? 200 : at > base ? 100 : 0);
  let j = q.length - 1,
    last = -2;
  for (let k = low.length - 1; k >= 0 && j >= 0; k--) {
    if (low[k] !== q[j]) continue;
    n += k === base || /[/_.-]/.test(low[k - 1]) ? 14 : last === k + 1 ? 8 : -4;
    last = k;
    j--;
  }
  return j >= 0 || n < 40 ? -1 : n + 100;
}
type Scored = [score: number, path: string];

export function rankFiles(q: string): [string, Scored[]] {
  const hits: Scored[] = [],
    loose: Scored[] = [];
  q = q.toLowerCase().replace(/\s+/g, '');
  for (let i = 0; i < repo.files.length; i++) {
    const n = scoreFile(q, i);
    if (n >= 0) (repo.lower[i].includes(q) ? hits : loose).push([n, repo.files[i]]);
  }
  return [q, (hits.length ? hits : loose).sort((a, b) => b[0] - a[0])];
}
export async function matchFiles(name: string) {
  const [q, hits] = rankFiles(name),
    asked = $('q').value.trim();
  const work = Promise.all([...new Set(hits.slice(0, 300).map(([, path]) => dirName(path).slice(0, -1)))].slice(0, 8).map(weigh));
  if (!(await soon(work, 150)))
    work.then(() => {
      if (location.pathname === '/search' && $('q').value.trim() === asked) runSearch(results.chosen);
    });
  const full = ([n, path]: Scored) => n + (stemOf(path).toLowerCase() === q || baseName(path).toLowerCase() === q ? 400 : 0) + (essentials.has(path) ? 160 : Math.max(-2, weights.get(path) ?? 0) * 8);
  return hits
    .map((x): Scored => [full(x), x[1]])
    .sort((a, b) => b[0] - a[0])
    .map(([, path]) => path);
}
export const subsystem = (q: string) => {
  const low = q.toLowerCase().replace(/^(v8\/)?(src\/)?|\/$/g, '');
  if (low.length < 3) return '';
  const names = (dir: string) => [baseName(dir), KNOWN_AS[dir] || ''].map(x => x.toLowerCase());
  return Object.keys(ESSENTIALS).find(dir => names(dir).includes(low)) || Object.keys(ESSENTIALS).find(dir => names(dir).some(x => x.startsWith(low) && low.length > x.length * 0.6)) || '';
};
