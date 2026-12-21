import { visit } from '../router.ts';
import { app, reading, view } from '../state.ts';
import type { SourceFile } from '../types.ts';
import { $, baseName, closest, escapeHTML, urlOf } from '../ui/dom.ts';
import { crumbs } from '../ui/format.ts';
import { placeIcon } from '../ui/icons.tsx';

export function drawHeader(file: SourceFile) {
  const ext = file.companions.find(c => c[1] === file.path)?.[0] || '';
  $('name').textContent = baseName(file.path).slice(0, ext ? -ext.length : undefined);
  $('place').innerHTML = placeIcon(file.path);
  $('map').hidden = false;
  $('crumbs').innerHTML = crumbs(file.path) + '<a id="within"></a>';
  const seg = file.companions.length ? `<div class="seg">${file.companions.map(([name, path]) => path === file.path ? `<b>${name}</b>` : `<a href="${urlOf(path)}" title="Trocar (O)">${name}</a>`).join('')}</div>` : '';
  const arch = file.arches.length ? `<select id="arch" aria-label="Arquitetura">${file.arches.map(([name, path]) => `<option value="${escapeHTML(path)}"${path === file.path ? ' selected' : ''}>${name}</option>`).join('')}</select>` : '';
  $('variants').innerHTML = seg + arch;
  $('tools').innerHTML = `<button id="copy" title="Copiar a referência (Y)"></button>` + (app.head ? '<a class="out" target="_blank" rel="noreferrer">GitHub<svg viewBox="0 0 16 16"><path d="M5 11 11.5 4.5M6 4h6v6"/></svg></a>' : '');
  drawCopy();
}
export const COPY = '<svg viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>', DONE = '<svg viewBox="0 0 16 16"><path d="m3 8.5 3.3 3.3L13 4.8"/></svg>';
export const rangeText = (first: string, last: string) => view.range ? first + view.range[0] + (view.range[1] > view.range[0] ? last + view.range[1] : '') : '';
export let copied = 0;
export function drawCopy() {
  const b = $('copy'), out = document.querySelector<HTMLAnchorElement>('#tools .out');
  if (!b || !view.file && !copied) return;
  if (!copied) b.innerHTML = COPY + (view.range ? `Copiar ${rangeText(':', '-')}` : 'Copiar caminho');
  if (out && view.file) out.href = `https://github.com/v8/v8/blob/${app.head}/${view.file.path}${rangeText('#L', '-L')}`;
}
export async function copyPlace() {
  await navigator.clipboard.writeText(reading().path + rangeText(':', '-'));
  const b = $('copy');
  if (!b) return;
  b.innerHTML = DONE + 'Copiado';
  clearTimeout(copied);
  copied = setTimeout(() => { copied = 0; drawCopy(); }, 1400);
}

export function start() {
  $('tools').addEventListener('click', e => { if (closest(e, '#copy')) copyPlace(); });
  $('variants').addEventListener('change', e => visit(urlOf((e.target as HTMLSelectElement).value)));
}
