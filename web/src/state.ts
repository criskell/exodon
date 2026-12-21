import type { Dir, HitFile, Named, SourceFile, Step } from './types.ts';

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
}

export const view: View = { file: null, char: 7.8, gutter: 60, word: '', range: null, found: [], foundLines: null, foundNow: -1, link: null, selecting: false, origin: 0 };

export const app = {
  files: [] as string[],
  lower: [] as string[],
  set: new Set<string>(),
  dirs: null as Map<string, Dir> | null,
  head: '',
  bytecodes: [] as [string, number][],
  visit: 0,
  last: '',
  marks: [] as Step[],
  at: '',
  tier: '',
  within: 0,
  listing: '',
  grow: 0,
  shown: false,
  motion: '',
  searching: false,
  chosen: 0,
  asked: '',
  most: 8,
  peeked: 0,
  layers: new Map<string, HitFile[]>(),
  rest: { rest: [] as HitFile[], layered: false },
};

export const reading = () => {
  if (!view.file) throw new Error('no file');
  return view.file;
};

export const dirs = () => app.dirs ?? new Map<string, Dir>();
