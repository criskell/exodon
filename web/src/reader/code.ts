import { goLine } from '../router.tsx';
import { reading, view } from '../state.ts';
import type { SourceFile, Spot, Sym } from '../types.ts';
import { $, baseName, closest, escapeHTML, urlOf } from '../ui/dom.ts';
import { count } from '../ui/format.ts';
import { BLAME, blameOf, wantBlame } from './blame.tsx';
import { foldsOf, lineAtRow, markFolded, rowCount, rowOf, runsOf, unfoldTo } from './fold.ts';
import { markPlace } from './Header.tsx';
import { drawMap } from './map.ts';

export const LINE = 24,
  BLOCK = 64,
  PAD = 14,
  HEAD = 96;
export const code = $('code'),
  canvas = $('canvas'),
  sticky = $('sticky');
export interface Block extends HTMLDivElement {
  marks: HTMLElement;
}

export const blocks = new Map<number, Block>();

export const scrolled = () => scrollY + HEAD - view.origin;
export const scrollToLine = (y: number) => scrollTo(0, Math.max(0, view.origin + y - HEAD));

export const yOf = (line: number) => rowOf(reading(), line) * LINE;
export const topLine = () => lineAtRow(reading(), Math.max(0, Math.floor(scrolled() / LINE)));

export function measure() {
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = '14px "Geist Mono"';
  view.char = probe.measureText('0'.repeat(100)).width / 100;
}

export function lineAt(file: SourceFile, offset: number) {
  let lo = 0,
    hi = file.lines.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (file.lines[mid] <= offset) lo = mid;
    else hi = mid;
  }
  return lo + 1;
}
export const lineStart = (file: SourceFile, n: number) => (n > file.lines.length ? file.text.length : file.lines[n - 1]);
export const lineText = (file: SourceFile, n: number) => file.text.slice(lineStart(file, n), lineStart(file, n + 1)).replace(/\r?\n$/, '');

export function firstToken(file: SourceFile, offset: number) {
  const t = file.tokens;
  let lo = 0,
    hi = t.length >> 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid * 2] + (t[mid * 2 + 1] >>> 4) <= offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function comment(s: string) {
  if (!/https?:|crbug|b\/\d|bugs?\.|v8:\d/.test(s)) return escapeHTML(s);
  let out = '',
    last = 0;
  for (const m of s.matchAll(/https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:)\]]|\bcrbug\.com\/[\w/]+|\bv8:\d{3,}/g)) {
    const href = m[0].startsWith('v8:') ? `https://crbug.com/v8/${m[0].slice(3)}` : m[0].startsWith('http') ? m[0] : `https://${m[0]}`,
      inside = CRSRC.exec(href);
    out += `${escapeHTML(s.slice(last, m.index))}${inside ? `<a href="${urlOf(`v8/${inside[1]}`, +inside[2])}" title="Abrir ${escapeHTML(inside[1])}:${inside[2]}">` : `<a href="${escapeHTML(href)}" target="_blank" rel="noreferrer">`}${escapeHTML(m[0])}</a>`;
    last = m.index! + m[0].length;
  }
  return out + escapeHTML(s.slice(last));
}

export function paint(file: SourceFile, from: number, to: number) {
  const { tokens, text } = file;
  let html = '',
    at = from;
  for (let i = firstToken(file, from) * 2; i < tokens.length && tokens[i] < to; i += 2) {
    const a = Math.max(tokens[i], from),
      b = Math.min(tokens[i] + (tokens[i + 1] >>> 4), to),
      cls = tokens[i + 1] & 15;
    if (a > at) html += escapeHTML(text.slice(at, a));
    const piece = text.slice(a, b);
    html += `<i class="t${cls}${file.names.has(tokens[i]) ? ' def' : ''}">${cls === 3 ? comment(piece) : escapeHTML(piece)}</i>`;
    at = b;
  }
  return html + escapeHTML(text.slice(at, to));
}

export function columns(s: string, upTo: number) {
  if (!s.includes('\t')) return upTo;
  let n = 0;
  for (let i = 0; i < upTo; i++) n = s[i] === '\t' ? (n & ~7) + 8 : n + 1;
  return n;
}
export function charAtColumn(s: string, column: number) {
  if (!s.includes('\t')) return column;
  let n = 0,
    i = 0;
  while (i < s.length) {
    n = s[i] === '\t' ? (n & ~7) + 8 : n + 1;
    if (n > column) break;
    i++;
  }
  return i;
}

export function box(block: number, line: number, col: number, len: number, cls: string) {
  const s = lineText(reading(), line);
  const a = columns(s, col),
    b = columns(s, Math.min(s.length, col + len));
  return `<u class="${cls}" style="top:${topIn(block, line)}px;left:${a * view.char}px;width:${(b - a) * view.char}px"></u>`;
}

const topIn = (b: number, line: number) => (rowOf(reading(), line) - b * BLOCK) * LINE;

export const isWord = (c: string | undefined) => c !== undefined && /[\w$]/.test(c);

export function paintMarks(b: number, el: Block) {
  const file = reading();
  let html = '';
  for (const [first, last] of runsOf(file, b)) html += marksIn(b, first, last);
  el.marks.innerHTML = html;
}

function marksIn(b: number, first: number, last: number) {
  const file = reading(),
    { word, range, found, foundNow, link } = view,
    from = lineStart(file, first),
    to = lineStart(file, last + 1);
  let html = '';
  if (range) {
    for (let n = Math.max(first, range[0]); n <= Math.min(last, range[1]); n++) html += `<u class="line" style="top:${topIn(b, n)}px"></u>`;
  }
  if (word) {
    for (let i = file.text.indexOf(word, from); i >= 0 && i < to; i = file.text.indexOf(word, i + word.length)) {
      if (isWord(file.text[i - 1]) || isWord(file.text[i + word.length])) continue;
      const n = lineAt(file, i);
      html += box(b, n, i - lineStart(file, n), word.length, '');
    }
  }
  if (found.length) {
    let lo = 0,
      hi = found.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (found[mid][0] < from) lo = mid + 1;
      else hi = mid;
    }
    for (; lo < found.length && found[lo][0] < to; lo++) {
      const n = lineAt(file, found[lo][0]);
      html += box(b, n, found[lo][0] - lineStart(file, n), found[lo][1], lo === foundNow ? 'now' : 'found');
    }
  }
  if (link && link.line >= first && link.line <= last) html += box(b, link.line, link.col ?? 0, link.name.length, 'link');
  return html;
}
export function repaintMarks() {
  markPlace();
  if (!view.file) return;
  blocks.forEach((el, b) => {
    paintMarks(b, el);
  });
}

export const DEAD = 'Nenhum build compila este trecho (#if desligado em todos)';

export function deadIn(file: SourceFile, first: number, last: number) {
  const out: [number, number][] = [];
  for (const [a, b] of file.dead) if (b >= first && a <= last) out.push([Math.max(a, first), Math.min(b, last)]);
  return out;
}

export const isDead = (file: SourceFile, line: number) => file.dead.some(([a, b]) => line >= a && line <= b);

const CRSRC = /^https:\/\/crsrc\.org\/c\/v8\/([^?#\s]+)\?l=(\d+)/;

export function torqueAt(file: SourceFile, line: number) {
  let lo = 0,
    hi = file.torque.length - 1,
    found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (file.torque[mid][0] <= line) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return file.torque[Math.max(0, found)] ?? null;
}

function torqueMarks(file: SourceFile, b: number, first: number, last: number) {
  let html = '';
  for (const [line, path, tq] of file.torque) {
    if (line < first) continue;
    if (line > last) break;
    html += `<a class="tq-mark" href="${urlOf(path, tq)}" title="de ${baseName(path)}:${tq}" style="top:${topIn(b, line)}px"></a>`;
  }
  return html;
}

export function makeBlock(b: number) {
  const file = reading(),
    rows = Math.min(rowCount(file) - b * BLOCK, BLOCK),
    side = view.blame && !file.rev ? BLAME : 0;
  let numbers = '',
    text = '',
    gutter = '',
    over = '';
  for (const [first, last] of runsOf(file, b)) {
    for (let n = first; n <= last; n++) numbers += `${n}\n`;
    text += paint(file, lineStart(file, first), lineStart(file, last + 1));
    if (file.torque.length) gutter += torqueMarks(file, b, first, last);
    for (const [from, to] of deadIn(file, first, last)) {
      const place = `style="top:${topIn(b, from)}px;height:${(to - from + 1) * LINE}px"`;
      gutter += `<b class="dead-bar" title="${DEAD}" ${place}></b>`;
      over += `<s class="dead" ${place}></s>`;
    }
    const { arrows, rests } = foldsIn(file, b, first, last);
    gutter += arrows;
    over += rests;
  }
  const el = document.createElement('div') as Block;
  el.className = 'block';
  el.style.cssText = `top:${b * BLOCK * LINE}px;width:100%;height:${rows * LINE}px`;
  el.innerHTML = `${side ? `<div class="blame" style="width:${side}px">${blameOf(file, b)}</div>` : ''}<pre class="gut" style="width:${view.gutter - side}px;left:${side}px">${gutter}${numbers}</pre><div class="body"><div></div><pre>\n${text}</pre>${over}</div>`;
  el.marks = el.lastElementChild!.firstElementChild as HTMLElement;
  paintMarks(b, el);
  return el;
}

const FOLD = '<svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg>';

function foldsIn(file: SourceFile, b: number, first: number, last: number) {
  let arrows = '',
    rests = '';
  const folds = foldsOf(file);
  for (let n = first; n <= last; n++) {
    const fold = folds.get(n);
    if (!fold) continue;
    const folded = file.folded!.has(n),
      size = fold.end - fold.from + 1,
      label = `${folded ? 'Expandir' : 'Recolher'} ${count(size, 'linha', 'linhas')} (F)`;
    arrows += `<button type="button" class="fold" tabindex="-1" data-fold="${n}" aria-expanded="${!folded}" aria-label="${label}" title="${label}" style="top:${topIn(b, n)}px">${FOLD}</button>`;
  }
  for (const gap of file.gaps ?? []) {
    const line = gap.from - 1;
    if (line < first || line > last) continue;
    const fold = [...file.folded!].map(n => folds.get(n)!).find(f => f.from === gap.from)!,
      s = lineText(file, line);
    rests += `<button type="button" class="rest" tabindex="-1" data-fold="${fold.line}" title="Expandir (F)" style="top:${topIn(b, line)}px;left:${(columns(s, s.length) + 1) * view.char}px">${count(gap.end - gap.from + 1, 'linha', 'linhas')}</button>`;
  }
  return { arrows, rests };
}

export function draw() {
  const { file } = view;
  if (!file || code.hidden) return;
  const at = scrolled(),
    total = Math.ceil(rowCount(file) / BLOCK),
    size = BLOCK * LINE;
  const from = Math.max(0, Math.floor(at / size - 0.6));
  const to = Math.min(total - 1, Math.floor((at + innerHeight) / size + 0.6));
  if (!view.selecting && getSelection()?.isCollapsed !== false) {
    for (const [b, el] of blocks)
      if (b < from - 1 || b > to + 1) {
        el.remove();
        blocks.delete(b);
      }
  }
  for (let b = from; b <= to; b++) {
    if (blocks.has(b)) continue;
    const el = makeBlock(b);
    let next: Block | null = null,
      nearest = Infinity;
    for (const [k, other] of blocks)
      if (k > b && k < nearest) {
        nearest = k;
        next = other;
      }
    canvas.insertBefore(el, next);
    blocks.set(b, el);
  }
  if (view.blame && !file.rev) wantBlame(file, from, to);
  code.classList.toggle('shifted', code.scrollLeft > 0);
  drawSticky();
}

export const isScope = (s: Sym) => s.end > s.line + 1 && s.kind !== 'namespace' && s.kind !== 'macro';
export let stickyKey = '';
export function drawSticky() {
  const file = reading(),
    rows: Sym[] = [];
  for (let depth = 0; depth < 3; depth++) {
    const top = lineAtRow(file, Math.floor(scrolled() / LINE) + depth);
    const next = (file.scopes ?? []).filter(s => s.line < top && s.end > top + 1)[depth];
    if (!next) break;
    rows.push(next);
  }
  const key = file.path + rows.map(s => s.line);
  if (key !== stickyKey) {
    stickyKey = key;
    sticky.hidden = !rows.length;
    sticky.innerHTML = rows
      .map(
        s => `<pre data-line="${s.line}"><span style="width:${view.gutter}px">${s.line}</span>${paint(file, lineStart(file, s.line), lineStart(file, s.line) + lineText(file, s.line).length)}</pre>`,
      )
      .join('');
  }
}

function layout(file: SourceFile) {
  view.gutter = Math.ceil((String(file.lines.length).length + 1.5) * view.char) + PAD + (view.blame && !file.rev ? BLAME : 0);
  for (const el of blocks.values()) el.remove();
  blocks.clear();
  stickyKey = '';
  canvas.style.height = `calc(${rowCount(file) * LINE}px + 35vh)`;
  canvas.style.width = `max(100%, ${view.gutter + (file.widest + 4) * view.char}px)`;
}

export function regutter() {
  if (!view.file) return;
  layout(view.file);
  draw();
}

export function refold() {
  view.link = null;
  regutter();
  drawMap();
}

export function show(file: SourceFile, top?: number) {
  view.file = file;
  view.found = [];
  view.foundLines = null;
  view.foundNow = -1;
  view.link = null;
  view.range = null;
  file.scopes ||= file.outline.filter(isScope).filter((s, i, all) => !i || all[i - 1].line !== s.line);
  foldsOf(file);
  markFolded(file);
  getSelection()?.removeAllRanges();
  layout(file);
  code.scrollLeft = 0;
  view.origin = code.getBoundingClientRect().top + scrollY;
  scrollTo(0, top || 0);
  draw();
}

export function reveal(line: number, col = 0) {
  unfoldTo(line);
  const y = yOf(line),
    at = scrolled(),
    h = innerHeight - HEAD;
  if (y < at + 90 || y > at + h - 90) scrollToLine(y - h * 0.3);
  const x = col * view.char + view.gutter;
  if (x > code.scrollLeft + code.clientWidth - 40 || x < code.scrollLeft + view.gutter) code.scrollLeft = x < code.clientWidth - 40 ? 0 : x - code.clientWidth / 2;
  draw();
}

export function pointAt(e: MouseEvent) {
  const { file } = view,
    r = code.getBoundingClientRect();
  const x = e.clientX - r.left,
    line = file ? lineAtRow(file, Math.floor((e.clientY - r.top) / LINE)) : 0;
  if (!file || x < view.gutter || line < 1 || line > file.lines.length) return null;
  const s = lineText(file, line);
  return { file, line, s, i: charAtColumn(s, Math.floor((x + code.scrollLeft - view.gutter) / view.char)) };
}

export function locate(e: MouseEvent): Spot | null {
  const { file } = view,
    r = code.getBoundingClientRect();
  const x = e.clientX - r.left,
    y = e.clientY - r.top;
  const line = file ? lineAtRow(file, Math.floor(y / LINE)) : 0;
  if (!file || line < 1 || line > file.lines.length) return null;
  if (x < view.gutter) return { line, gutter: true };
  const s = lineText(file, line),
    i = charAtColumn(s, Math.floor((x + code.scrollLeft - view.gutter) / view.char));
  const include = /^\s*#\s*include\s*["<]([^">]+)[">]/.exec(s);
  if (include) {
    const col = s.indexOf(include[1]);
    return i >= col && i < col + include[1].length ? { line, col, name: include[1], include: true } : { line };
  }
  if (!isWord(s[i])) return { line };
  let a = i,
    b = i;
  while (isWord(s[a - 1])) a--;
  while (isWord(s[b])) b++;
  const name = s.slice(a, b),
    t = firstToken(file, lineStart(file, line) + a) * 2;
  const inside = file.tokens[t] <= lineStart(file, line) + a ? file.tokens[t + 1] & 15 : 0;
  if (/^\d/.test(name) || inside === 1 || inside === 2 || inside === 4 || inside === 5 || (inside === 3 && !/[A-Z_]/.test(name))) return { line };
  const before = s.slice(0, a);
  const qual = /(\w+)(?:<[^<>]*>)?::$/.exec(before)?.[1] || /\b(v8_flags)\.$/.exec(before)?.[1] || '';
  return { line, col: a, name, qual, link: inside !== 3 };
}

export function findAll(q: string) {
  view.found = [];
  view.foundLines = null;
  view.foundNow = -1;
  if (q) {
    const flags = /[A-Z]/.test(q) ? 'g' : 'gi';
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    for (const m of reading().text.matchAll(re)) view.found.push([m.index!, m[0].length]);
  }
}

export function offsetOf(node: Node, offset: number) {
  const el = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.block');
  if (!el) return -1;
  const pre = el.querySelector('.body pre'),
    r = document.createRange();
  if (!pre?.contains(node)) return -1;
  r.setStart(pre, 0);
  r.setEnd(node, offset);
  const file = reading();
  let left = r.toString().length,
    end = 0;
  for (const [first, last] of runsOf(file, Math.round(parseFloat(el.style.top) / LINE / BLOCK))) {
    const from = lineStart(file, first);
    end = lineStart(file, last + 1);
    if (left < end - from) return from + left;
    left -= end - from;
  }
  return end;
}

export function snippet(file: SourceFile, line: number, end: number, most: number) {
  let first = line,
    last = line;
  while (first > 1 && first > line - 6 && /^\s*(\/\/|\*|\/\*|template|@)/.test(lineText(file, first - 1))) first--;
  while (last < Math.min(end, file.lines.length) && last - first + 1 < most) last++;
  const range = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const indent = Math.min(
    ...range
      .map(n => lineText(file, n))
      .filter(s => s.trim())
      .map(s => s.length - s.trimStart().length),
  );
  return range
    .map(n => {
      const a = lineStart(file, n),
        b = a + lineText(file, n).replace(/\s*\\?$/, '').length;
      return paint(file, Math.min(a + indent, b), b);
    })
    .join('\n');
}

export function extent(file: SourceFile, line: number, end?: number) {
  const own = file.outline.find(s => s.line === line && s.end > line);
  if ((end && end > line) || own) return [line, Math.max(end || 0, own?.end || 0)];
  const around = file.outline.findLast(s => s.line < line && s.end >= line && s.end - s.line < 24 && s.kind !== 'macro');
  if (around) return [around.line, around.end];
  let depth = 0,
    n = line;
  for (; n < Math.min(line + 14, file.lines.length); n++) {
    for (const c of lineText(file, n)) depth += c === '(' || c === '{' ? 1 : c === ')' || c === '}' ? -1 : 0;
    if (depth <= 0) break;
  }
  return [line, n];
}

export function listenToCode() {
  sticky.addEventListener('click', e => {
    const row = closest(e, 'pre');
    if (row) goLine(+row.dataset.line!);
  });
  document.addEventListener('copy', e => {
    const s = getSelection();
    if (!s || s.isCollapsed || !code.contains(s.anchorNode)) return;
    const r = s.getRangeAt(0);
    const a = offsetOf(r.startContainer, r.startOffset),
      b = offsetOf(r.endContainer, r.endOffset);
    if (!view.all && (a < 0 || b < 0)) return;
    const { text } = reading();
    e.clipboardData?.setData('text/plain', view.all ? text : text.slice(a, b));
    e.preventDefault();
  });
  code.addEventListener('scroll', draw, { passive: true });
  addEventListener('scroll', draw, { passive: true });
  new ResizeObserver(() => {
    if (!view.file) return;
    view.origin = code.getBoundingClientRect().top + scrollY;
    draw();
  }).observe(code);
}
