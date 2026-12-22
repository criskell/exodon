import { dirs, repo } from '../state.ts';
import type { Dir, Family, Pair } from '../types.ts';
import { baseName, dirName } from '../ui/dom.ts';

export const LIFTED = 'v8/src/compiler/turboshaft';
export const inside = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`);
export const within = (path: string, dir: string) => inside(path, dir) && (dir !== dirName(LIFTED).slice(0, -1) || !inside(path, LIFTED));

export const HOUSEKEEPING = /^(OWNERS|DEPS|DIR_METADATA|COMMON_OWNERS)$/;

export const FAMILY = /^(.+?)(-inl\.h|\.(?:cc|h|tq|c|cpp))$/;
export const RANK = ['.cc', '.cpp', '.c', '.tq', '.h', '-inl.h'];
export function familiesOf(paths: string[]): Family[] {
  const groups = new Map<string, Pair[]>();
  for (const p of paths) {
    const [, stem, ext] = FAMILY.exec(baseName(p)) || ['', baseName(p), ''],
      key = dirName(p) + (ext ? '' : '/') + stem;
    const group = groups.get(key);
    if (group) group.push([ext, p]);
    else groups.set(key, [[ext, p]]);
  }
  return [...groups].map(([key, files]) => {
    files.sort((a, b) => RANK.indexOf(a[0]) - RANK.indexOf(b[0]));
    return { path: files[0][1], files, label: files.length > 1 ? baseName(key) : baseName(files[0][1]) };
  });
}

export const stemOf = (path: string) => FAMILY.exec(baseName(path))?.[1] || baseName(path);

export function buildDirs() {
  const all = (repo.dirs = new Map<string, Dir>([['', { dirs: [], files: [] }]]));
  const dirOf = (path: string): Dir => {
    let d = all.get(path);
    if (!d) {
      all.set(path, (d = { dirs: [], files: [] }));
      dirOf(path.slice(0, Math.max(0, path.lastIndexOf('/')))).dirs.push(path);
    }
    return d;
  };
  for (const f of repo.files) dirOf(f.slice(0, Math.max(0, f.lastIndexOf('/')))).files.push(f);
}

export const sizeOf = (path: string): number => {
  const d = dirs().get(path);
  if (!d) return 0;
  return (d.size ??= d.files.length + d.dirs.reduce((n, p) => n + sizeOf(p), 0));
};
