const LINE = 24, BLOCK = 64, PAD = 14, HEAD = 96;
const code = $('code'), canvas = $('canvas'), sticky = $('sticky');
const blocks = new Map();
const view = { file: null, char: 7.8, gutter: 60, word: '', range: null, found: [], foundNow: -1, link: null, selecting: false, origin: 0 };
const scrolled = () => scrollY + HEAD - view.origin;
const scrollToLine = y => scrollTo(0, Math.max(0, view.origin + y - HEAD));

function measure() {
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = '14px "Geist Mono"';
  view.char = probe.measureText('0'.repeat(100)).width / 100;
}

function lineAt(file, offset) {
  let lo = 0, hi = file.lines.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (file.lines[mid] <= offset) lo = mid; else hi = mid;
  }
  return lo + 1;
}
const lineStart = (file, n) => n > file.lines.length ? file.text.length : file.lines[n - 1];
const lineText = (file, n) => file.text.slice(lineStart(file, n), lineStart(file, n + 1)).replace(/\r?\n$/, '');

function firstToken(file, offset) {
  const t = file.tokens;
  let lo = 0, hi = t.length >> 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid * 2] + (t[mid * 2 + 1] >>> 4) <= offset) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function comment(s) {
  if (!/https?:|crbug|b\/\d|bugs?\.|v8:\d/.test(s)) return escapeHTML(s);
  let out = '', last = 0;
  for (const m of s.matchAll(/https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:)\]]|\bcrbug\.com\/[\w/]+|\bv8:\d{3,}/g)) {
    const href = m[0].startsWith('v8:') ? 'https://crbug.com/v8/' + m[0].slice(3) : m[0].startsWith('http') ? m[0] : 'https://' + m[0];
    out += escapeHTML(s.slice(last, m.index)) + `<a href="${escapeHTML(href)}" target="_blank" rel="noreferrer">${escapeHTML(m[0])}</a>`;
    last = m.index + m[0].length;
  }
  return out + escapeHTML(s.slice(last));
}

function paint(file, from, to) {
  const { tokens, text } = file;
  let html = '', at = from;
  for (let i = firstToken(file, from) * 2; i < tokens.length && tokens[i] < to; i += 2) {
    const a = Math.max(tokens[i], from), b = Math.min(tokens[i] + (tokens[i + 1] >>> 4), to), cls = tokens[i + 1] & 15;
    if (a > at) html += escapeHTML(text.slice(at, a));
    const piece = text.slice(a, b);
    html += `<i class="t${cls}${file.names.has(tokens[i]) ? ' def' : ''}">${cls === 3 ? comment(piece) : escapeHTML(piece)}</i>`;
    at = b;
  }
  return html + escapeHTML(text.slice(at, to));
}

function columns(s, upTo) {
  if (!s.includes('\t')) return upTo;
  let n = 0;
  for (let i = 0; i < upTo; i++) n = s[i] === '\t' ? (n & ~7) + 8 : n + 1;
  return n;
}
function charAtColumn(s, column) {
  if (!s.includes('\t')) return column;
  let n = 0, i = 0;
  while (i < s.length) {
    n = s[i] === '\t' ? (n & ~7) + 8 : n + 1;
    if (n > column) break;
    i++;
  }
  return i;
}

function box(first, line, col, len, cls) {
  const s = lineText(view.file, line);
  const a = columns(s, col), b = columns(s, Math.min(s.length, col + len));
  return `<u class="${cls}" style="top:${(line - first) * LINE}px;left:${a * view.char}px;width:${(b - a) * view.char}px"></u>`;
}

const isWord = c => c !== undefined && /[\w$]/.test(c);

function paintMarks(b, el) {
  const { file, word, range, found, foundNow, link } = view;
  const first = b * BLOCK + 1, from = lineStart(file, first), to = lineStart(file, first + BLOCK);
  let html = '';
  if (range) {
    for (let n = Math.max(first, range[0]); n <= Math.min(first + BLOCK - 1, range[1]); n++) html += `<u class="line" style="top:${(n - first) * LINE}px"></u>`;
  }
  if (word) {
    for (let i = file.text.indexOf(word, from); i >= 0 && i < to; i = file.text.indexOf(word, i + word.length)) {
      if (isWord(file.text[i - 1]) || isWord(file.text[i + word.length])) continue;
      const n = lineAt(file, i);
      html += box(first, n, i - lineStart(file, n), word.length, '');
    }
  }
  if (found.length) {
    let lo = 0, hi = found.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (found[mid][0] < from) lo = mid + 1; else hi = mid; }
    for (; lo < found.length && found[lo][0] < to; lo++) {
      const n = lineAt(file, found[lo][0]);
      html += box(first, n, found[lo][0] - lineStart(file, n), found[lo][1], lo === foundNow ? 'now' : 'found');
    }
  }
  if (link && link.line >= first && link.line < first + BLOCK) html += box(first, link.line, link.col, link.name.length, 'link');
  el.marks.innerHTML = html;
}
function repaintMarks() {
  drawCopy();
  if (!view.file) return;
  blocks.forEach((el, b) => paintMarks(b, el));
}

function makeBlock(b) {
  const { file } = view, first = b * BLOCK + 1, last = Math.min(file.lines.length, first + BLOCK - 1);
  let numbers = '';
  for (let n = first; n <= last; n++) numbers += n + '\n';
  const el = document.createElement('div');
  el.className = 'block';
  el.style.cssText = `top:${b * BLOCK * LINE}px;width:100%;height:${(last - first + 1) * LINE}px`;
  el.innerHTML = `<pre class="gut" style="width:${view.gutter}px">${numbers}</pre><div class="body"><div></div><pre>\n${paint(file, lineStart(file, first), lineStart(file, last + 1))}</pre></div>`;
  el.marks = el.lastChild.firstChild;
  paintMarks(b, el);
  return el;
}

function draw() {
  const { file } = view;
  if (!file || code.hidden) return;
  const at = scrolled(), count = Math.ceil(file.lines.length / BLOCK), size = BLOCK * LINE;
  const from = Math.max(0, Math.floor(at / size - .6));
  const to = Math.min(count - 1, Math.floor((at + innerHeight) / size + .6));
  if (!view.selecting && getSelection().isCollapsed) {
    for (const [b, el] of blocks) if (b < from - 1 || b > to + 1) { el.remove(); blocks.delete(b); }
  }
  for (let b = from; b <= to; b++) {
    if (blocks.has(b)) continue;
    const el = makeBlock(b);
    let next = null, nearest = Infinity;
    for (const [k, other] of blocks) if (k > b && k < nearest) { nearest = k; next = other; }
    canvas.insertBefore(el, next);
    blocks.set(b, el);
  }
  code.classList.toggle('shifted', code.scrollLeft > 0);
  drawSticky();
}

const isScope = s => s.end > s.line + 1 && s.kind !== 'namespace' && s.kind !== 'macro';
let stickyKey = '';
function drawSticky() {
  const { file } = view;
  let rows = [];
  for (let depth = 0; depth < 3; depth++) {
    const top = Math.floor(scrolled() / LINE) + 1 + depth;
    const next = file.scopes.filter(s => s.line < top && s.end > top + 1)[depth];
    if (!next) break;
    rows.push(next);
  }
  const key = file.path + rows.map(s => s.line);
  if (key !== stickyKey) {
    stickyKey = key;
    sticky.hidden = !rows.length;
    sticky.innerHTML = rows.map(s => `<pre data-line="${s.line}"><span style="width:${view.gutter}px">${s.line}</span>${paint(file, lineStart(file, s.line), lineStart(file, s.line) + lineText(file, s.line).length)}</pre>`).join('');
  }
}
sticky.addEventListener('click', e => {
  const row = e.target.closest('pre');
  if (row) goLine(+row.dataset.line);
});

function show(file, top) {
  view.file = file;
  view.found = [];
  view.foundLines = null;
  view.foundNow = -1;
  view.link = null;
  view.range = null;
  file.scopes ||= file.outline.filter(isScope).filter((s, i, all) => !i || all[i - 1].line !== s.line);
  view.gutter = Math.ceil((String(file.lines.length).length + 1.5) * view.char) + PAD;
  getSelection().removeAllRanges();
  blocks.forEach(el => el.remove());
  blocks.clear();
  canvas.style.height = `calc(${file.lines.length * LINE}px + 35vh)`;
  canvas.style.width = `max(100%, ${view.gutter + (file.widest + 4) * view.char}px)`;
  code.scrollLeft = 0;
  view.origin = code.getBoundingClientRect().top + scrollY;
  scrollTo(0, top || 0);
  draw();
}

function reveal(line, col = 0) {
  const y = (line - 1) * LINE, at = scrolled(), h = innerHeight - HEAD;
  if (y < at + 90 || y > at + h - 90) scrollToLine(y - h * .3);
  const x = col * view.char + view.gutter;
  if (x > code.scrollLeft + code.clientWidth - 40 || x < code.scrollLeft + view.gutter) code.scrollLeft = x < code.clientWidth - 40 ? 0 : x - code.clientWidth / 2;
  draw();
}

function locate(e) {
  const { file } = view, r = code.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const line = Math.floor(y / LINE) + 1;
  if (!file || line < 1 || line > file.lines.length) return null;
  if (x < view.gutter) return { line, gutter: true };
  const s = lineText(file, line), i = charAtColumn(s, Math.floor((x + code.scrollLeft - view.gutter) / view.char));
  const include = /^\s*#\s*include\s*["<]([^">]+)[">]/.exec(s);
  if (include) {
    const col = s.indexOf(include[1]);
    return i >= col && i < col + include[1].length ? { line, col, name: include[1], include: true } : { line };
  }
  if (!isWord(s[i])) return { line };
  let a = i, b = i;
  while (isWord(s[a - 1])) a--;
  while (isWord(s[b])) b++;
  const name = s.slice(a, b), t = firstToken(file, lineStart(file, line) + a) * 2;
  const inside = file.tokens[t] <= lineStart(file, line) + a ? file.tokens[t + 1] & 15 : 0;
  if (/^\d/.test(name) || inside === 1 || inside === 2 || inside === 4 || inside === 5 || inside === 3 && !/[A-Z_]/.test(name)) return { line };
  const before = s.slice(0, a);
  const qual = /(\w+)(?:<[^<>]*>)?::$/.exec(before)?.[1] || /\b(v8_flags)\.$/.exec(before)?.[1] || '';
  return { line, col: a, name, qual, link: inside !== 3 };
}

function findAll(q) {
  view.found = [];
  view.foundLines = null;
  view.foundNow = -1;
  if (q) {
    const flags = /[A-Z]/.test(q) ? 'g' : 'gi';
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    for (const m of view.file.text.matchAll(re)) view.found.push([m.index, m[0].length]);
  }
}

function offsetOf(node, offset) {
  const el = (node.nodeType === 1 ? node : node.parentElement).closest('.block');
  if (!el) return -1;
  const pre = el.querySelector('.body pre'), r = document.createRange();
  if (!pre.contains(node)) return -1;
  r.setStart(pre, 0);
  r.setEnd(node, offset);
  return lineStart(view.file, Math.round(parseFloat(el.style.top) / LINE) + 1) + r.toString().length;
}
document.addEventListener('copy', e => {
  const s = getSelection();
  if (s.isCollapsed || !code.contains(s.anchorNode)) return;
  const r = s.getRangeAt(0);
  const a = offsetOf(r.startContainer, r.startOffset), b = offsetOf(r.endContainer, r.endOffset);
  if (!view.all && (a < 0 || b < 0)) return;
  e.clipboardData.setData('text/plain', view.all ? view.file.text : view.file.text.slice(a, b));
  e.preventDefault();
});
code.addEventListener('scroll', draw, { passive: true });
addEventListener('scroll', draw, { passive: true });
new ResizeObserver(() => {
  if (!view.file) return;
  view.origin = code.getBoundingClientRect().top + scrollY;
  draw();
}).observe(code);

function snippet(file, line, end, most) {
  let first = line, last = line;
  while (first > 1 && first > line - 6 && /^\s*(\/\/|\*|\/\*|template|@)/.test(lineText(file, first - 1))) first--;
  while (last < Math.min(end, file.lines.length) && last - first + 1 < most) last++;
  const range = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const indent = Math.min(...range.map(n => lineText(file, n)).filter(s => s.trim()).map(s => s.length - s.trimStart().length));
  return range.map(n => {
    const a = lineStart(file, n), b = a + lineText(file, n).replace(/\s*\\?$/, '').length;
    return paint(file, Math.min(a + indent, b), b);
  }).join('\n');
}


function extent(file, line, end) {
  const own = file.outline.find(s => s.line === line && s.end > line);
  if (end > line || own) return [line, Math.max(end || 0, own?.end || 0)];
  const around = file.outline.filter(s => s.line < line && s.end >= line && s.end - s.line < 24 && s.kind !== 'macro').pop();
  if (around) return [around.line, around.end];
  let depth = 0, n = line;
  for (; n < Math.min(line + 14, file.lines.length); n++) {
    for (const c of lineText(file, n)) depth += c === '(' || c === '{' ? 1 : c === ')' || c === '}' ? -1 : 0;
    if (depth <= 0) break;
  }
  return [line, n];
}

function excerpt(file, line, most, end, title, note = '') {
  const [from, to] = extent(file, line, end);
  if (to - from + 1 <= most + 5) most += 5;
  const rest = to - from + 1 - most;
  return `<figure data-path="${escapeHTML(file.path)}" data-line="${from}"><figcaption><b>${escapeHTML(title)}</b><span>${escapeHTML(note)}</span></figcaption><div class="panel"><a class="source" href="${urlOf(file.path, line)}">${escapeHTML(file.path)} <span>${line}</span></a><pre>${snippet(file, from, to, most)}</pre>${rest > 0 ? `<a class="more" href="${urlOf(file.path, from)}">continua por mais ${rest} ${rest === 1 ? 'linha' : 'linhas'}</a>` : ''}</div></figure>`;
}
