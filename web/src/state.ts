import { type ProjectName, projectOf } from './project.ts';
import type { Dir, Entry, Listed, Named, SourceFile, Step } from './types.ts';
import { signal } from './ui/signal.ts';

export interface View {
  file: SourceFile | null;
  char: number;
  gutter: number;
  word: string;
  range: [number, number] | null;
  found: [at: number, length: number][];
  foundLines: number[] | null;
  foundNow: number;
  link: Named | null;
  selecting: boolean;
  origin: number;
  all?: boolean;
  blame?: boolean;
}

export const view: View = { file: null, char: 7.8, gutter: 60, word: '', range: null, found: [], foundLines: null, foundNow: -1, link: null, selecting: false, origin: 0 };

interface Repo {
  files: string[];
  lower: string[];
  set: Set<string>;
  dirs: Map<string, Dir> | null;
  prior: Float32Array;
  entries: Record<ProjectName, Listed>;
  heads: Record<string, string>;
}

export const repo: Repo = { files: [], lower: [], set: new Set(), dirs: null, prior: new Float32Array(0), entries: { v8: [], linux: [] }, heads: {} };

export const headOf = (path: string) => repo.heads[projectOf(path).name] ?? '';

export type Order = 'weight' | 'name';

export const head = signal('');
export const here = signal<ProjectName | null>(null);
export const order = signal<Order>(localStorage.order === 'name' ? 'name' : 'weight');
export const theme = signal(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export const sideOpen = signal(document.documentElement.classList.contains('side'));
export const at = signal('');
export const marked = signal<{ name: string; steps: Step[] }>({ name: '', steps: [] });
export const enclosing = signal<Entry | undefined>(undefined);
export const progress = signal('');

let visits = 0;
export const begin = () => ++visits;
export const visiting = () => visits;
export const stale = (visit: number) => visit !== visits;
export const byName = () => order.value === 'name';

export const reading = () => {
  if (!view.file) throw new Error('no file');
  return view.file;
};

export const dirs = () => repo.dirs ?? new Map<string, Dir>();
