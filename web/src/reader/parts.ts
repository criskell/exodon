import type { SourceFile } from '../types.ts';
import { lineText } from './code.ts';

export interface Part {
  line: number;
  from: number;
  end: number;
  opener: number;
}

interface Open {
  line: number;
  branch: number;
  outer: Open | null;
}

interface Condition {
  line: number;
  before: Open | null;
  after: Open | null;
  split: boolean;
  branch: number;
}

const DIRECTIVE = /^#\s*(?:(if)|(el)|(endif))/;
const ENDS_ALONE = /^[)\]};,\s]*(\/\/.*|\/\*.*)?\\?$/;
const NOT_A_HEADER = /^\s*(#|\/\/|$)|([;{}:,(]|\*\/|\\)\s*$/;
const LEFT = 123,
  RIGHT = 125;

export function partsOf(file: SourceFile): Part[] {
  const { text, tokens, lines } = file,
    parts: Part[] = [],
    conditions: Condition[] = [];
  let line = 1,
    open: Open | null = null,
    branch = 0,
    branches = 0,
    run: { first: number; last: number; single: boolean } | null = null;

  const lineTo = (offset: number) => {
    while (line < lines.length && lines[line] <= offset) line++;
    return line;
  };
  const add = (first: number, from: number, end: number, opener = 0) => {
    if (end >= from) parts.push({ line: first, from, end, opener });
  };
  const endRun = () => {
    if (run && run.last - run.first > 1) add(run.first, run.first + 1, run.last);
    run = null;
  };
  const close = (at: number) => {
    const from = open;
    if (!from) return;
    open = from.outer;
    const last = lineTo(at);
    if (from.branch !== branch || last < from.line + 2) return;
    const rest = text.slice(at + 1, lines[last] ?? text.length).trimEnd(),
      end = ENDS_ALONE.test(rest) ? last : last - 1,
      alone = lineText(file, from.line).trim() === '{' && from.line > 1 && !NOT_A_HEADER.test(lineText(file, from.line - 1));
    if (alone) add(from.line - 1, from.line, end, from.line);
    else add(from.line, from.line + 1, end, from.line);
  };
  const scan = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      const c = text.charCodeAt(i);
      if (c === LEFT) open = { line: lineTo(i), branch, outer: open };
      else if (c === RIGHT) close(i);
    }
  };
  const direct = (word: RegExpExecArray, at: number) => {
    if (word[1]) {
      conditions.push({ line: at, before: open, after: null, split: false, branch });
      branch = ++branches;
      return;
    }
    const condition = conditions.at(-1);
    if (!condition) return;
    add(condition.line, condition.line + 1, at - 1);
    if (word[2]) {
      if (!condition.split) condition.after = open;
      condition.split = true;
      condition.line = at;
      open = condition.before;
      branch = ++branches;
      return;
    }
    conditions.pop();
    if (condition.split) open = condition.after;
    branch = condition.branch;
  };
  const note = (from: number, to: number) => {
    const first = lineTo(from);
    if (text.slice(lines[first - 1], from).trim()) return endRun();
    const last = lineTo(to - 1),
      single = first === last;
    if (run?.single && single && first === run.last + 1) run.last = last;
    else {
      endRun();
      run = { first, last, single };
    }
  };

  let at = 0;
  for (let i = 0; i < tokens.length; i += 2) {
    const from = tokens[i],
      to = from + (tokens[i + 1] >>> 4),
      kind = tokens[i + 1] & 15;
    scan(at, from);
    if (kind === 3) note(from, to);
    else if (kind === 5) {
      const word = DIRECTIVE.exec(text.slice(from, Math.min(to, from + 24)));
      if (word) direct(word, lineTo(from));
    }
    at = to;
  }
  scan(at, text.length);
  endRun();
  return parts;
}
