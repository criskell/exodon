import { go } from '../router.tsx';
import { enclosing, reading, view } from '../state.ts';
import type { Fold, SourceFile, Sym } from '../types.ts';
import { closest } from '../ui/dom.ts';
import { signal } from '../ui/signal.ts';
import { BLOCK, code, firstToken, lineAt, lineStart, lineText, refold, topLine, yOf } from './code.ts';
import { partsOf } from './parts.ts';

const GROUPS = /^((torque )?(class|struct|enum|union|shape|namespace)|macro)$/;

export const allFolded = signal(false);

function braceLine(file: SourceFile, s: Sym) {
  const { text, tokens } = file,
    stop = lineStart(file, s.end + 1),
    initializers = !GROUPS.test(s.kind) && !file.path.endsWith('.tq');
  let token = firstToken(file, lineStart(file, s.line)) * 2,
    parens = 0,
    braces = 0,
    listed = false,
    closed = false,
    first = 0,
    before = '';
  for (let i = lineStart(file, s.line); i < stop; i++) {
    while (token < tokens.length && tokens[token] + (tokens[token + 1] >>> 4) <= i) token += 2;
    const kind = tokens[token + 1] & 15;
    if (token < tokens.length && tokens[token] <= i && (kind === 2 || kind === 3)) {
      i = tokens[token] + (tokens[token + 1] >>> 4) - 1;
      continue;
    }
    const c = text[i];
    if (/\s/.test(c)) continue;
    if (c === '(') parens++;
    else if (c === ')') {
      parens--;
      closed = true;
    } else if (c === '}' && braces) braces--;
    else if (c === ':' && !parens && !braces && closed && initializers) {
      if (text[i + 1] === ':') i++;
      else listed = true;
    } else if (c === '{') {
      if (braces) braces++;
      else if (!parens) {
        first ||= i + 1;
        if (!listed || !/[\w>]/.test(before)) return lineAt(file, i);
        braces = 1;
      }
    }
    before = c;
  }
  return first && lineAt(file, first - 1);
}

export function foldsOf(file: SourceFile): Map<number, Fold> {
  if (file.folds) return file.folds;
  const folds = new Map<number, Fold>(),
    openers = new Set<number>();
  for (const s of file.outline) {
    if (s.end <= s.line || (folds.get(s.line)?.end ?? 0) >= s.end) continue;
    const macro = s.kind === 'macro',
      brace = macro ? s.line : braceLine(file, s);
    if (!brace) continue;
    if (!macro) openers.add(brace);
    const from = !macro && brace > s.line && lineText(file, brace).trim() === '{' ? brace : brace + 1;
    if (s.end > from || (macro && s.end === from)) folds.set(s.line, { line: s.line, from, end: s.end, kind: GROUPS.test(s.kind) ? 'group' : 'body' });
  }
  for (const { line, from, end, opener } of partsOf(file)) {
    const known = folds.get(line);
    if (!openers.has(opener) && (!known || (known.kind === 'part' && known.end < end))) folds.set(line, { line, from, end, kind: 'part' });
  }
  file.folds = folds;
  file.folded = new Set(remembered(file).filter(n => folds.has(n)));
  hide(file);
  return folds;
}

const keyOf = (file: SourceFile) => `fold:${file.path}${file.rev ? `@${file.rev}` : ''}`;
const remembered = (file: SourceFile): number[] => JSON.parse(sessionStorage.getItem(keyOf(file)) ?? '[]');

function remember(file: SourceFile) {
  try {
    if (file.folded?.size) sessionStorage.setItem(keyOf(file), JSON.stringify([...file.folded]));
    else sessionStorage.removeItem(keyOf(file));
  } catch {
    sessionStorage.clear();
  }
}

const bodies = (file: SourceFile) => {
  const all = [...foldsOf(file).values()],
    only = (kind: Fold['kind']) => all.filter(f => f.kind === kind);
  return [only('body'), only('group'), all].find(some => some.length) ?? [];
};

function hide(file: SourceFile) {
  const gaps: NonNullable<SourceFile['gaps']> = [];
  let before = 0;
  for (const { from, end } of [...file.folded!].map(n => file.folds!.get(n)!).sort((a, b) => a.from - b.from || b.end - a.end)) {
    const last = gaps.at(-1);
    if (last && from <= last.end) {
      before += Math.max(0, end - last.end);
      last.end = Math.max(last.end, end);
      continue;
    }
    gaps.push({ from, end, before });
    before += end - from + 1;
  }
  file.gaps = gaps;
}

export function markFolded(file: SourceFile) {
  const all = bodies(file);
  allFolded.value = all.length > 0 && all.every(f => file.folded!.has(f.line));
}

type Gap = NonNullable<SourceFile['gaps']>[number];

function gapsUntil(file: SourceFile, passed: (gap: Gap) => boolean) {
  const gaps = file.gaps ?? [];
  let lo = 0,
    hi = gaps.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (passed(gaps[mid])) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
const gapBefore = (file: SourceFile, passed: (gap: Gap) => boolean): Gap | undefined => file.gaps?.[gapsUntil(file, passed) - 1];

const hiddenBy = (gap: Gap | undefined) => (gap ? gap.before + gap.end - gap.from + 1 : 0);

export function rowOf(file: SourceFile, line: number) {
  const gap = gapBefore(file, g => g.from <= line);
  return gap && line <= gap.end ? gap.from - 2 - gap.before : line - 1 - hiddenBy(gap);
}
export const lineAtRow = (file: SourceFile, row: number) => row + 1 + hiddenBy(gapBefore(file, g => g.from - 1 - g.before <= row));
export const rowCount = (file: SourceFile) => file.lines.length - hiddenBy(file.gaps?.at(-1));
export const isHidden = (file: SourceFile, line: number) => line <= (gapBefore(file, g => g.from <= line)?.end ?? 0);

export function runsOf(file: SourceFile, block: number) {
  const runs: [first: number, last: number][] = [],
    stop = Math.min(rowCount(file), (block + 1) * BLOCK);
  for (let row = block * BLOCK; row < stop;) {
    const first = lineAtRow(file, row),
      gap = file.gaps?.[gapsUntil(file, g => g.from <= first)],
      last = Math.min(first + stop - row - 1, gap ? gap.from - 1 : file.lines.length);
    runs.push([first, last]);
    row += last - first + 1;
  }
  return runs;
}

function apply(file: SourceFile) {
  hide(file);
  remember(file);
  markFolded(file);
  refold();
}

export function toggleFold(line: number) {
  const file = reading(),
    folded = file.folded!;
  if (!foldsOf(file).has(line)) return;
  if (!folded.delete(line)) folded.add(line);
  apply(file);
}

export function unfoldTo(line: number) {
  const file = reading();
  if (!isHidden(file, line)) return;
  for (const n of file.folded!) {
    const fold = file.folds!.get(n)!;
    if (line >= fold.from && line <= fold.end) file.folded!.delete(n);
  }
  apply(file);
}

export function toggleAll() {
  const file = reading(),
    all = bodies(file),
    top = topLine(),
    away = yOf(top) - (scrollY - view.origin);
  if (!all.length) return;
  if (allFolded.peek()) file.folded!.clear();
  else for (const f of all) file.folded!.add(f.line);
  apply(file);
  if (top > 1) scrollTo(0, view.origin + yOf(top) - away);
}

export function toggleHere() {
  const file = reading(),
    marked = view.range?.[0],
    shown = marked && Math.abs(yOf(marked) + view.origin - scrollY - innerHeight / 2) < innerHeight / 2,
    line = shown ? marked : (enclosing.peek()?.line ?? topLine());
  const fold = [...foldsOf(file).values()].filter(f => f.line <= line && f.end >= line).sort((a, b) => b.line - a.line)[0];
  if (!fold) return;
  toggleFold(fold.line);
  go(file.path, fold.line, { replace: true });
}

export function listenToFolds() {
  code.addEventListener('click', e => {
    const at = closest(e, '[data-fold]');
    if (!at) return;
    toggleFold(+at.dataset.fold!);
    code.focus({ preventScroll: true });
  });
}
