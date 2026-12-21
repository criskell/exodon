const $ = id => document.getElementById(id);
const escapeHTML = s => s.replace(/[&<>"]/g, c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;');
const baseName = p => p.slice(p.lastIndexOf('/') + 1);
const dirName = p => p.slice(0, p.lastIndexOf('/') + 1);
const urlOf = (path, line) => '/' + path.split('/').map(encodeURIComponent).join('/') + (line ? '#L' + line : '');
const query = params => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== false));

async function getJSON(route, params, signal) {
  const r = await fetch(`/api/${route}?${query(params)}`, { signal });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

class List {
  constructor(host, height, draw, pick) {
    this.height = height;
    this.draw = draw;
    this.pick = pick;
    this.items = [];
    this.active = -1;
    this.host = host;
    host.classList.add('list');
    host.tabIndex = 0;
    this.inner = host.appendChild(document.createElement('div'));
    host.addEventListener('scroll', () => this.render(), { passive: true });
    new ResizeObserver(() => this.render(true)).observe(host);
    host.addEventListener('click', e => {
      const i = this.indexOf(e.target);
      if (i >= 0) this.pick(this.items[i], e, i);
    });
    host.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.move(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Enter' && this.items[this.active]) {
        this.pick(this.items[this.active], e, this.active);
      }
    });
  }
  indexOf(el) {
    const row = el.closest?.('.row');
    return row ? +row.dataset.i : -1;
  }
  set(items, active = -1, keepScroll = false) {
    this.items = items;
    this.active = active;
    this.inner.style.height = items.length * this.height + 'px';
    if (!keepScroll) this.host.scrollTop = 0;
    this.render(true);
  }
  render(force) {
    const h = this.host.clientHeight;
    if (!h) return;
    const from = Math.max(0, Math.floor(this.host.scrollTop / this.height) - 8);
    const to = Math.min(this.items.length, Math.ceil((this.host.scrollTop + h) / this.height) + 8);
    if (!force && from === this.from && to === this.to) return;
    this.from = from;
    this.to = to;
    let html = '';
    for (let i = from; i < to; i++) {
      const [cls, body, title] = this.draw(this.items[i], i);
      html += `<div class="row ${cls}${i === this.active ? ' on' : ''}" data-i="${i}" title="${escapeHTML(title || '')}" style="top:${i * this.height}px;height:${this.height}px">${body}</div>`;
    }
    this.inner.innerHTML = html;
  }
  move(d) {
    let i = this.active + d;
    if (!this.items[i]) return;
    this.activate(i);
  }
  activate(i, center) {
    this.active = i;
    const top = i * this.height, h = this.host.clientHeight, at = this.host.scrollTop, pad = this.pad?.(i) || 0;
    if (top < at + pad || top + this.height > at + h) {
      this.host.scrollTop = center ? top - h / 2 : top < at + pad ? top - pad : top + this.height - h;
    }
    this.render(true);
  }
}

const markText = (text, col, len) =>
  escapeHTML(text.slice(0, col)) + '<mark>' + escapeHTML(text.slice(col, col + len)) + '</mark>' + escapeHTML(text.slice(col + len));

const cache = new Map();

function decode(path, buffer) {
  const head = new Uint32Array(buffer, 0, 2);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, head[0])));
  const tokens = new Uint32Array(buffer, 8 + head[0], head[1] * 2);
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(buffer, 8 + head[0] + head[1] * 8));
  const lines = [0];
  let widest = 0;
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
    widest = Math.max(widest, i - lines[lines.length - 1]);
    if (i + 1 < text.length) lines.push(i + 1);
  }
  widest = Math.max(widest, text.length - lines[lines.length - 1]);
  const outline = meta.outline.map(([name, kind, scope, line, end, decl]) => ({ name, kind, scope, line, end, decl }));
  if (text.includes('\t')) widest *= 2;
  const names = new Set(outline.map(s => text.indexOf(s.name, lines[s.line - 1])));
  return { ...meta, path, text, tokens, lines, widest, outline, names };
}

function load(path, response) {
  const hit = cache.get(path);
  if (hit) {
    cache.delete(path);
    cache.set(path, hit);
    return hit.file ? hit.file : hit.promise;
  }
  const entry = {};
  entry.promise = (response || fetch('/api/file?path=' + encodeURIComponent(path)))
    .then(async r => {
      if (!r.ok) throw new Error('missing');
      return entry.file = decode(path, await r.arrayBuffer());
    })
    .catch(e => { cache.delete(path); throw e; });
  cache.set(path, entry);
  if (cache.size > 48) cache.delete(cache.keys().next().value);
  entry.promise.catch(() => {});
  return entry.promise;
}
