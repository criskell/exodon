import { HEAD, LINE, scrolled } from './code.ts';
import { goLine } from '../router.ts';
import { markTiers } from '../sidebar/tree.ts';
import { app, view } from '../state.ts';
import type { Entry, SourceFile, Sym } from '../types.ts';
import { $, escapeHTML, urlOf } from '../ui/dom.ts';
import { List } from '../ui/list.ts';

export const outline = new List<Entry>($('outline'), 28, s => [
  s.decl ? 'decl' : /^(class|struct|torque (class|struct|shape))$/.test(s.kind) ? 'type' : '',
  `<span style="padding-left:${s.depth * 12}px">${escapeHTML(s.name)}</span>` + (s.end > s.line ? `<em style="width:${Math.min(56, Math.round(Math.sqrt(s.end - s.line) * 4))}px"></em>` : ''),
  `${s.scope ? s.scope + '::' : ''}${s.name}, linha ${s.line}${s.end > s.line ? `, ${s.end - s.line + 1} linhas` : ''}`,
], s => goLine(s.line));
export function entriesOf(file: SourceFile): Entry[] {
  if (file.entries) return file.entries;
  const open: Sym[] = [];
  return file.entries = file.outline.filter(s => s.kind !== 'namespace').map(s => {
    while (open.length && open[open.length - 1].end < s.line) open.pop();
    const last = s.scope.split('::').pop() ?? '';
    const entry = { ...s, depth: Math.min(open.length, 4), owner: !open.length && /^[A-Z]/.test(last) ? last : '' };
    if (s.end > s.line) open.push(s);
    return entry;
  });
}
export function drawOutline() {
  const { file } = view;
  if (!file) return;
  const q = $('outline-filter').value.toLowerCase();
  const entries = entriesOf(file);
  outline.set(q ? entries.filter(s => `${s.owner}::${s.name}`.toLowerCase().includes(q)).map(s => ({ ...s, depth: 0 })) : entries);
  followOutline();
}
export function followOutline() {
  if (!view.file || $('outline-filter').value) return;
  const top = (scrolled() + (innerHeight - HEAD) * .3) / LINE + 2, items = outline.items;
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid].line <= top) lo = mid + 1; else hi = mid; }
  if (lo - 1 !== outline.active && lo) outline.activate(lo - 1, true);
  const s = items[lo - 1], where = $('within');
  app.within = s?.line || 0;
  if (where) {
    const owner = s?.scope.split('::').pop() ?? '';
    where.innerHTML = s ? `${/^[A-Z]/.test(owner) ? escapeHTML(owner) + '::' : ''}<b>${escapeHTML(s.name)}</b>` : '';
    if (s) where.href = urlOf(view.file.path, s.line);
  }
  markTiers(s && /^Visit[A-Z]/.test(s.name) ? s.name.slice(5) : s?.kind === 'handler' ? s.name : '');
}

export function start() {
  $('outline-filter').addEventListener('input', drawOutline);
}
