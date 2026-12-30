import { enclosing, reading, view } from '../state.ts';
import { $, escapeHTML } from '../ui/dom.ts';
import { calm } from '../ui/page.ts';
import { HEAD, LINE, isDead, lineAt, scrolled, yOf } from './code.ts';
import { lineAtRow } from './fold.ts';

let grown = 0;
export const growMap = () => {
  grown = calm.matches ? 0 : performance.now();
};

export let mapInk: string[] | null = null,
  mapAsked = 0;
export const mapLine = (x: number) => Math.min(reading().lines.length, 1 + Math.floor((x / $('map').clientWidth) * reading().lines.length));
export const functionAt = (line: number) => view.file?.entries?.findLast(s => s.line <= line && s.end >= line && s.end > s.line);
export function drawMap() {
  if (!mapAsked) mapAsked = requestAnimationFrame(paintMap);
}
export function paintMap() {
  mapAsked = 0;
  const { file } = view,
    canvas = $('map');
  canvas.hidden = !file;
  if (!file || !canvas.clientWidth) return;
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    q = Math.min(devicePixelRatio, 2),
    n = file.lines.length;
  if (canvas.width !== Math.round(w * q)) {
    canvas.width = w * q;
    canvas.height = h * q;
  }
  const bars = Math.min(n, Math.floor(w / 3)),
    step = w / bars;
  if (file.shape?.length !== bars) {
    file.shape = new Float32Array(bars);
    for (let i = 0; i < bars; i++) {
      const from = Math.floor((i * n) / bars),
        to = Math.max(from + 1, Math.floor(((i + 1) * n) / bars));
      let sum = 0;
      for (let l = from; l < to; l++) sum += Math.min(80, (file.lines[l + 1] ?? file.text.length) - file.lines[l] - 1);
      file.shape[i] = Math.max(0, sum) / (to - from) / 80;
    }
    const shape = file.shape,
      sorted = shape.slice().sort(),
      low = sorted[(bars * 0.03) | 0],
      span = sorted[(bars * 0.98) | 0] - low || 1;
    file.shape = shape.map(v => 0.08 + 0.92 * Math.min(1, Math.max(0, (v - low) / span)));
  }
  if (!mapInk) {
    const css = getComputedStyle(document.documentElement);
    mapInk = ['--edge', '--blue', '--accent', '--head', '--row', '--string'].map(v => css.getPropertyValue(v).trim());
  }
  const g = canvas.getContext('2d')!,
    [rest, own, seen, name, band, hit] = mapInk;
  const top = Math.max(0, scrolled() / LINE),
    first = lineAtRow(file, Math.floor(top)) - 1 + (top % 1),
    last = lineAtRow(file, Math.floor(top + (innerHeight - HEAD) / LINE)) - 1,
    now = functionAt(enclosing.peek()?.line ?? 0);
  g.setTransform(q, 0, 0, q, 0, 0);
  g.clearRect(0, 0, w, h);
  const age = grown ? performance.now() - grown : 1e4;
  if (age > 700) grown = 0;
  g.fillStyle = band;
  g.fillRect((first / n) * w, 0, Math.max(3, ((Math.min(n, last) - first) / n) * w), h);
  for (let i = 0; i < bars; i++) {
    const line = (i * n) / bars,
      next = ((i + 1) * n) / bars,
      ease = Math.min(1, Math.max(0, (age - (i / bars) * 280) / 400)),
      tall = Math.max(1, file.shape![i] * (h - 2) * (1 - (1 - ease) ** 3));
    g.fillStyle = next > first && line < last ? seen : now && next >= now.line && line < now.end ? own : rest;
    g.globalAlpha = file.dead.length && isDead(file, Math.floor((line + next) / 2) + 1) ? 0.28 : 1;
    g.fillRect(i * step, h - tall, Math.max(1, step - 1), tall);
  }
  g.globalAlpha = 1;
  g.fillStyle = name;
  if (now) g.fillRect(((now.line - 1) / n) * w, 0, 1.5, h);
  if (view.found.length) {
    g.fillStyle = hit;
    let last = -9;
    view.foundLines ||= view.found.map(f => lineAt(file, f[0]));
    for (const line of view.foundLines) {
      const x = ((line - 1) / n) * w;
      if (x - last >= 2) g.fillRect((last = x), 0, 2, 9);
    }
  }
  if (grown) drawMap();
}
export const scrub = (e: PointerEvent) => {
  const line = mapLine(e.offsetX);
  scrollTo(0, Math.max(0, view.origin + yOf(line) - HEAD - (innerHeight - HEAD) * 0.3));
};

export function listenToMap() {
  new MutationObserver(() => {
    mapInk = null;
    drawMap();
  }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  new ResizeObserver(() => drawMap()).observe($('map'));
  $('map').addEventListener('pointerdown', e => {
    if (e.button) return;
    $('map').setPointerCapture(e.pointerId);
    scrub(e);
  });
  $('map').addEventListener('pointermove', e => {
    if ($('map').hasPointerCapture(e.pointerId)) scrub(e);
    const line = mapLine(Math.max(0, e.offsetX)),
      at = functionAt(line),
      tip = $('tip');
    tip.hidden = false;
    tip.innerHTML = `<b>${escapeHTML(at?.name || '')}</b>${line.toLocaleString('pt-BR')}`;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX - tip.offsetWidth / 2))}px`;
  });
  $('map').addEventListener('pointerleave', () => {
    $('tip').hidden = true;
  });
}
