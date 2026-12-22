import { KNOWN_AS, SECTIONS } from '../data/stages.ts';
import { getJSON } from '../model/api.ts';
import { familiesOf, HOUSEKEEPING, LIFTED, within } from '../model/files.ts';
import { essentials, inOrder, late, weigh, weighing, weights } from '../model/relevance.ts';
import { visit } from '../router.tsx';
import { at, byName, dirs, marked, repo } from '../state.ts';
import type { Family, Step, Symbol as SymbolInfo } from '../types.ts';
import { $, baseName, closest, escapeHTML, urlOf } from '../ui/dom.ts';
import { FOLDER_ICONS, fileIcon, icon } from '../ui/icons.tsx';
import { List, type Row } from '../ui/list.ts';
import { extLinks, prefixed } from '../ui/names.tsx';
import { calm } from '../ui/page.ts';
import { watch } from '../ui/signal.ts';
import { EASE } from './toggle.ts';

export interface Item extends Family {
  depth: number;
  parent: number;
  dir?: boolean;
  section?: boolean;
  edge?: boolean;
}

export const opened = new Set<string>(JSON.parse(sessionStorage.opened || '["v8", "v8/src"]'));

export const ROW = 30;
export const CHEVRON = '<svg class="chevron" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
export function markOf(x: Item) {
  const { name, steps } = marked.peek(),
    mine = steps.filter(m => (x.dir ? within(m.path, x.path) : x.files.some(f => f[1] === m.path)));
  const m = mine.find(m => m.label !== 'Declaração' && m.label !== 'Emissão') || mine[0];
  return m && (!x.dir || (x.path !== 'v8/src' && !opened.has(x.path))) ? `<a class="mark" href="${urlOf(m.path, m.line)}" title="${escapeHTML(name)}, ${escapeHTML(m.label)}">${m.line}</a>` : '';
}
const essentialOf = (x: Item) => (x.essential ? x.files.map(f => essentials.get(f[1])).find(Boolean) : undefined);

export let tree: List<Item>;

const drawRow = (x: Item, i: number): Row => {
  if (x.section) return ['section', `<div>${x.label}</div>`, ''];
  const near: boolean = !!x.depth && tree.active >= 0 && x.parent === tree.items[tree.active].parent;
  const guides: string = x.depth ? `<s${near ? ' class="near"' : ''} style="width:${x.depth * 16}px"></s>` : '',
    mark = markOf(x),
    pad = `style="padding-left:${6 + x.depth * 16}px"`;
  if (x.dir) {
    const open = opened.has(x.path);
    return [
      open ? 'dir open' : 'dir',
      `<div ${pad}>${CHEVRON}${icon(FOLDER_ICONS[x.path] || (open ? 'unfolded' : 'folder'))}<span>${escapeHTML(x.label)}</span><small>${x.path === LIFTED ? 'em compiler' : KNOWN_AS[x.path] || ''}</small>${mark}</div>${guides}`,
      x.path,
    ];
  }
  const many = x.files.length > 1,
    on: boolean = i === tree.active;
  return [
    x.edge ? 'edge' : '',
    `<div ${pad}>${many ? icon('pair') : fileIcon(x.path)}<a href="${urlOf(x.path)}" tabindex="-1">${prefixed(on ? baseName(x.path) : x.label, x.path)}</a>${many ? `<small>${extLinks(x.files, on ? x.path : '')}</small>` : ''}${mark}</div>${guides}`,
    x.path + (essentialOf(x) ? `\n${essentialOf(x)!.what}` : ''),
  ];
};

const pickRow = (x: Item, e: Event) => {
  if (x.section) return;
  if (!x.dir) {
    if (e.type === 'keydown') visit(urlOf(x.path));
    return;
  }
  if (closest(e, 'a')) return;
  const arrow = closest(e, '.row')?.querySelector('.chevron')?.getBoundingClientRect(),
    at = e instanceof MouseEvent ? e.clientX : -1;
  const url = `/${x.path}/`;
  if ((arrow && at > arrow.left - 4 && at < arrow.right + 4) || !dirs().has(x.path) || decodeURIComponent(location.pathname) === url) return toggleFolder(x);
  if (!opened.has(x.path)) toggleFolder(x);
  visit(url);
};
export let trunkIs = '';
const rowsOf = () => [...tree.inner.children] as HTMLElement[];
const itemOf = (row: HTMLElement) => tree.items[+row.dataset.i!];
export function toggleFolder(x: Item) {
  const before = new Map(rowsOf().map(row => [itemOf(row).path || itemOf(row).label, row.offsetTop]));
  if (!opened.delete(x.path)) opened.add(x.path);
  drawTree();
  if (calm.matches) return;
  for (const row of rowsOf()) {
    const y = itemOf(row),
      was = before.get(y.path || y.label);
    if (was === row.offsetTop) continue;
    row.animate(was === undefined ? { opacity: [0, 1], transform: ['translateY(-10px)', 'none'] } : { transform: [`translateY(${was - row.offsetTop}px)`, 'none'] }, { duration: 220, easing: EASE });
  }
}
export function drawTree() {
  if (!repo.dirs) return;
  sessionStorage.opened = JSON.stringify([...opened]);
  const all = repo.dirs,
    items: Item[] = [];
  const folder = (path: string, label: string, depth: number, inner: () => void) => {
    items.push({ path, label, depth, dir: true, files: [], parent: -1 });
    if (opened.has(path)) inner();
  };
  const walk = (path: string, depth: number) => {
    const d = all.get(path);
    if (!d) return;
    const first = (name: string) => (a: string, b: string) => +(b === name) - +(a === name);
    const dirs = path === 'v8' ? [...d.dirs].sort((a, b) => first('v8/src')(a, b) || first('v8/include')(a, b)) : d.dirs;
    const sub = (x: string, deep: number) => folder(x, baseName(x), deep, () => walk(x, deep + 1));
    if (path === 'v8/src') {
      const left = new Set(dirs);
      for (const [label, names] of [...SECTIONS, ['Infraestrutura', null] as const]) {
        items.push({ section: true, label, depth, path: '', files: [], parent: -1 });
        for (const x of names ? names.map(n => `v8/src/${n}`).filter(x => left.has(x) || (x === LIFTED && all.has(x))) : [...left]) {
          left.delete(x);
          sub(x, depth);
        }
      }
    } else for (const x of dirs) if (x !== LIFTED && !late(x)) sub(x, depth);
    const list = inOrder(familiesOf(d.files.filter(f => f === at.peek() || !HOUSEKEEPING.test(baseName(f)))));
    if (!byName() && path && !weights.has(d.files[0]) && !weighing.has(path)) weigh(path);
    list.forEach((x, i) => {
      const path = x.files.some(f => f[1] === at.peek()) ? at.peek() : x.path;
      items.push({ ...x, path, depth, parent: -1, edge: x.essential && list[i + 1] && !list[i + 1].essential });
    });
    if (path !== 'v8/src') for (const x of dirs) if (late(x)) sub(x, depth);
  };
  walk('', 0);
  const last: number[] = [];
  items.forEach((x, i) => {
    x.parent = x.depth ? last[x.depth - 1] : -1;
    last[x.depth] = i;
  });
  tree.set(items, at.peek() ? items.findIndex(x => x.path === at.peek()) : -1, true);
}
export function revealInTree(path: string) {
  at.value = path;
  if (!repo.dirs) return;
  const parts = path.split('/');
  for (let i = 1; i < parts.length + +repo.dirs.has(path); i++) {
    const dir = parts.slice(0, i).join('/');
    if (within(path, dir)) opened.add(dir);
  }
  drawTree();
  if (tree.active >= 0) tree.activate(tree.active, true);
}

export const trails = new Map<string, Step[]>();
export let tierTimer = 0,
  asking = '';
export function markTiers(name: string) {
  if (name === asking) return;
  asking = name;
  clearTimeout(tierTimer);
  tierTimer = window.setTimeout(
    async () => {
      const steps = !name
        ? []
        : trails.get(name) ||
          (await getJSON<SymbolInfo>('symbol', { name })
            .then(s => s.trail?.steps || [])
            .catch((): Step[] => []));
      if (name) trails.set(name, steps);
      if (asking !== name) return;
      marked.value = { name, steps };
    },
    name ? 120 : 0,
  );
}

export function createTree() {
  tree = new List<Item>($('tree'), ROW, drawRow, pickRow);
  const paintRows = tree.render.bind(tree);
  watch(marked, () => tree.render(true));
  tree.move = (d: number) => {
    let i = tree.active + d;
    if (tree.items[i]?.section) i += d;
    if (tree.items[i]) tree.activate(i);
  };
  tree.pad = (i: number) => tree.items[i].depth * ROW;
  $('tree').insertAdjacentHTML('afterbegin', '<div id="trunk"></div><div id="pill"></div>');
  tree.render = (force = false) => {
    paintRows(force);
    $('pill').style.opacity = tree.active < 0 ? '0' : '1';
    if (tree.active >= 0) $('pill').style.transform = `translateY(${tree.active * ROW + 1}px)`;
    const top = tree.host.scrollTop,
      rows: number[] = [];
    for (let k = 0; ; k++) {
      let i = Math.floor(top / ROW) + k;
      while (tree.items[i] && tree.items[i].depth > k) i = tree.items[i].parent;
      const x = tree.items[i];
      if (!x?.dir || x.depth !== k || !opened.has(x.path) || i * ROW >= top + k * ROW) break;
      rows.push(i);
    }
    if (!force && trunkIs === rows.join()) return;
    trunkIs = rows.join();
    $('trunk').innerHTML = rows
      .map((i, k) => {
        const [cls, body, title] = tree.draw(tree.items[i], i);
        return `<div class="row ${cls}${i === tree.active ? ' on' : ''}" data-i="${i}" title="${escapeHTML(title ?? '')}" style="top:${k * ROW}px;height:${ROW}px">${body}</div>`;
      })
      .join('');
  };
  $('tree').addEventListener('keydown', e => {
    const x = tree.items[tree.active];
    if (!x || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    const open = x.dir && opened.has(x.path),
      path = x.path;
    if (e.key === 'ArrowRight' ? x.dir && !open : open) {
      toggleFolder(x);
      tree.activate(tree.items.findIndex((y: Item) => y.path === path));
    } else if (e.key === 'ArrowLeft' && x.parent >= 0) tree.activate(x.parent);
  });
}
