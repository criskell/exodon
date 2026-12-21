export type Pair = [label: string, path: string];

export interface Sym {
  name: string;
  kind: string;
  scope: string;
  line: number;
  end: number;
  decl: boolean;
}

export interface Entry extends Sym {
  depth: number;
  owner: string;
}

export interface SourceFile {
  path: string;
  text: string;
  tokens: Uint32Array;
  lines: number[];
  widest: number;
  outline: Sym[];
  names: Set<number>;
  arch: string;
  arches: Pair[];
  companions: Pair[];
  layer: string;
  entries?: Entry[];
  scopes?: Sym[];
  shape?: Float32Array;
}

export interface Dir {
  dirs: string[];
  files: string[];
  size?: number;
}

export interface Family {
  path: string;
  files: Pair[];
  label: string;
  essential?: boolean;
  rank?: number;
  i?: number;
}

export type Hit = [line: number, col: number, len: number, text: string];

export interface HitFile {
  path: string;
  layer: string;
  arch: string;
  test: boolean;
  hits: Hit[];
}

export interface Hits {
  total: number;
  shown: number;
  files: HitFile[];
}

export interface Def {
  name: string;
  kind: string;
  scope: string;
  sig: string;
  path: string;
  line: number;
  end: number;
  decl: boolean;
  arch: string;
  exact?: boolean;
}

export interface Step {
  label: string;
  note: string;
  path: string;
  line: number;
}

export interface Symbol {
  name: string;
  defs: Def[];
  trail: { title: string; steps: Step[] } | null;
  refs: Hits;
}

export interface Boot {
  head: string;
  files: string[];
  bytecodes: [name: string, line: number][];
}

export interface Spot {
  line: number;
  col?: number;
  name?: string;
  qual?: string;
  link?: boolean;
  include?: boolean;
  gutter?: boolean;
}

export interface Named extends Spot {
  name: string;
}

export interface Choice {
  href: string;
  name: string;
  note: string;
  icon?: string;
  tall?: boolean;
  others?: string;
}

export interface Place {
  name: string;
  inner?: string;
  line?: number;
  end?: number;
}

export type Params = Record<string, string | number | boolean | undefined>;
