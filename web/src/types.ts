import type { ProjectName } from './project.ts';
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

export interface Fold {
  line: number;
  from: number;
  end: number;
  kind: 'body' | 'group' | 'part';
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
  folds?: Map<number, Fold>;
  folded?: Set<number>;
  gaps?: { from: number; end: number; before: number }[];
  dead: [from: number, to: number][];
  rev?: string;
  torque: [line: number, path: string, tq: number][];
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

export interface Located {
  path: string;
  line: number;
}

export interface RunSection {
  kind: 'bytecode' | 'maglev' | 'code' | 'turbofan' | 'tier' | 'deopt' | 'output';
  title: string;
  text: string;
}

export interface Run {
  sections: RunSection[];
  names: Record<string, Located>;
  reasons: Record<string, Located>;
  roles?: Record<string, (Located & { role: 'ignition' | 'maglev' | 'turbofan' | 'codegen' })[]>;
  ms: number;
  truncated: boolean;
  timeout: boolean;
}

export interface Fun {
  id: number;
  name: string;
  scope: string;
  path: string;
  line: number;
  callers: number;
}

export interface Edge {
  fun: Fun;
  how: 'direct' | 'template' | 'virtual' | 'value';
  count: number;
  sites: { path: string; line: number; col: number; text: string }[];
}

export interface Calls {
  root: Fun;
  callers: Edge[];
  callees: Edge[];
  more: number;
}

export interface Change {
  hash: string;
  author: string;
  time: number;
  summary: string;
  review: string;
  added: number;
  removed: number;
  path: string;
}

export interface Commit {
  hash: string;
  author: string;
  time: number;
  summary: string;
  review: string;
}

export interface Blame {
  commits: Commit[];
  lines: [line: number, commit: number][];
  whole: boolean;
}

export interface Use {
  path: string;
  line: number;
  col: number;
  within: string;
  text: string;
  how?: 'read' | 'write' | 'call';
}

export interface Refs {
  def: Use | null;
  total: number;
  writes?: number;
  uses: Use[];
  overrides: Use[];
}

export interface Lineage {
  class: Def;
  bases: Def[];
  derived: { depth: number; class: Def }[];
  more: number;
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
  why?: 'uncompiled' | 'inactive';
  tq?: [path: string, line: number];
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

export type Listed = [name: string, line: number][];

export interface BootProject {
  name: ProjectName;
  head: string;
  files: string[];
  entries: Listed;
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
