import { matchFiles } from '../model/match.ts';
import { entriesOf } from '../reader/outline.ts';
import { recent } from '../router.tsx';
import { dirs, repo } from '../state.ts';
import type { Choice, Place, SourceFile, Sym } from '../types.ts';
import { baseName, dirName, urlOf } from '../ui/dom.ts';
import { FOLDER_ICONS, icon } from '../ui/icons.tsx';
import { symbolIcon } from './choices.tsx';

export const CITED = /([\w./+-]+\.(?:cc|cpp|c|h|tq|js|mjs|py|gn|gni|md))(?::|#L|\(|\s+(?:linha\s+|line\s+|L)?)(\d+)(?:-L?(\d+))?/;
export function locator(q: string): Place | null {
  const inner = /^([^\s@]*)@([\w~:$]*)$/.exec(q);
  if (inner) return { name: inner[1], inner: inner[2] };
  let m = /^([^\s:#@()]*)(?::|#L?)(\d*)(?:-L?(\d*)|:\d*)?:?$/.exec(q);
  if (m && !m[2] && m[1] && !m[1].includes('.')) m = null;
  m ||= CITED.exec(q);
  return m && { name: m[1], line: +m[2] || 0, end: +m[3] || 0 };
}
export const lastFile = (): string | undefined => recent().find(p => repo.set.has(p));
export async function filesNamed(name: string): Promise<string[]> {
  if (!name) {
    const last = lastFile();
    return last ? [last] : [];
  }
  const parts = name.split('/').filter(x => x && x !== '.' && x !== '..');
  if (parts.length > 1)
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(i).join('/');
      if (repo.set.has(path)) return [path];
    }
  return (await matchFiles(parts.join('/'))).slice(0, 10);
}
export function foldersNamed(name: string, limit: number): Choice[] {
  const q = name.toLowerCase().replace(/^\/|\/$/g, '');
  return q.length < 2
    ? []
    : [...dirs().keys()]
        .filter(d => d && (q.includes('/') ? `/${d}`.includes(`/${q}`) : baseName(d).startsWith(q)))
        .sort((a, b) => +b.startsWith('v8/src') - +a.startsWith('v8/src') || a.length - b.length)
        .slice(0, limit)
        .map(d => ({ icon: icon(FOLDER_ICONS[d] || 'folder'), href: `/${d}/`, name: `${baseName(d)}/`, note: dirName(d).slice(0, -1) }));
}
export function innerChoices(file: SourceFile, q: string): Choice[] {
  const low = q.toLowerCase(),
    full = (s: Sym) => `${s.scope}::${s.name}`.toLowerCase();
  const list = entriesOf(file).filter(s => full(s).includes(low));
  if (low) list.sort((a, b) => +b.name.toLowerCase().startsWith(low) - +a.name.toLowerCase().startsWith(low));
  return list.slice(0, 200).map(s => ({ icon: symbolIcon(s.kind), href: urlOf(file.path, s.line), name: s.name, note: `${s.owner ? `${s.owner}, ` : ''}linha ${s.line}` }));
}
