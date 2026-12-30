import { commitURL } from '../project.ts';
import { getJSON } from '../model/api.ts';
import { view } from '../state.ts';
import type { Blame, Commit, SourceFile } from '../types.ts';
import { escapeHTML } from '../ui/dom.ts';
import { signal } from '../ui/signal.ts';
import { blocks, regutter } from './code.ts';
import { lineAtRow, rowOf, runsOf } from './fold.ts';

export const BLAME = 232;
const CHUNK = 200,
  YEARS = 8 * 365 * 86400;

interface Known {
  lines: Map<number, Commit>;
  asked: Set<number>;
}

const known = new Map<string, Known>();
export const blaming = signal(localStorage.blame === '1');
view.blame = blaming.peek();

const MONTH = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric' });
const DAY = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
export const monthOf = (c: Commit) =>
  MONTH.format(c.time * 1000)
    .replace(' de ', ' ')
    .replace('.', '');
export const dayOf = (c: Commit) => DAY.format(c.time * 1000);

const knownOf = (path: string) => {
  let k = known.get(path);
  if (!k) known.set(path, (k = { lines: new Map(), asked: new Set() }));
  return k;
};

export const commitAt = (path: string, line: number) => known.get(path)?.lines.get(line);

export function blameHTML(file: SourceFile, first: number, last: number, above = first - 1) {
  const lines = known.get(file.path)?.lines,
    now = Date.now() / 1000;
  let html = '';
  for (let n = first; n <= last; n++) {
    const c = lines?.get(n);
    if (!c) {
      html += '<i class="wait"></i>';
      continue;
    }
    const age = Math.min(1, Math.max(0, (now - c.time) / YEARS)).toFixed(2);
    html +=
      lines!.get(n === first ? above : n - 1) === c
        ? `<i data-l="${n}" class="same" style="--age:${age}"></i>`
        : `<i data-l="${n}" style="--age:${age}"><b>${escapeHTML(c.author)}</b><time>${monthOf(c)}</time></i>`;
  }
  return html;
}

export const blameOf = (file: SourceFile, block: number) =>
  runsOf(file, block)
    .map(([first, last]) => blameHTML(file, first, last, lineAtRow(file, rowOf(file, first) - 1)))
    .join('');

function repaint(path: string, from: number, to: number) {
  const file = view.file;
  if (!file || file.path !== path || !view.blame) return;
  for (const [b, el] of blocks) {
    if (!runsOf(file, b).some(([first, last]) => last >= from && first <= to + 1)) continue;
    const column = el.querySelector('.blame');
    if (column) column.innerHTML = blameOf(file, b);
  }
}

async function ask(file: SourceFile, chunk: number) {
  const from = chunk * CHUNK + 1,
    to = Math.min(file.lines.length, from + CHUNK - 1),
    k = knownOf(file.path);
  k.asked.add(chunk);
  const got = await getJSON<Blame>('blame', { path: file.path, from, to }).catch(() => null);
  if (!got) {
    k.asked.delete(chunk);
    return;
  }
  for (const [line, i] of got.lines) k.lines.set(line, got.commits[i]);
  repaint(file.path, from, to);
}

export function wantBlame(file: SourceFile, fromBlock: number, toBlock: number) {
  const k = knownOf(file.path);
  for (let b = fromBlock; b <= toBlock; b++)
    for (const [from, to] of runsOf(file, b)) {
      const first = Math.max(0, Math.floor((from - 1) / CHUNK) - 1),
        last = Math.min(Math.floor((file.lines.length - 1) / CHUNK), Math.floor((to - 1) / CHUNK) + 1);
      for (let c = first; c <= last; c++) if (!k.asked.has(c)) ask(file, c);
    }
}

export function toggleBlame() {
  blaming.value = !blaming.peek();
  view.blame = blaming.peek();
  localStorage.blame = view.blame ? '1' : '0';
  regutter();
}

export const CommitCard = ({ commit }: { commit: Commit }) => (
  <div class="commit">
    <p class="commit-sum">{commit.summary}</p>
    <p class="commit-meta">
      <span>{commit.author}</span>
      <time>{dayOf(commit)}</time>
    </p>
    <p class="commit-links">
      <code>{commit.hash.slice(0, 11)}</code>
      {commit.review && (
        <a href={commit.review} target="_blank" rel="noreferrer">
          Gerrit
        </a>
      )}
      <a href={commitURL(commit.hash, view.file?.path ?? '')} target="_blank" rel="noreferrer">
        GitHub
      </a>
    </p>
  </div>
);
